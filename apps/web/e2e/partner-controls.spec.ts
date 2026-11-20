import { expect, test, type Page, type Request } from "@playwright/test";

type Reply = { data?: unknown; status?: number; error?: string };

async function partnerFixture(page: Page, baseURL: string, handle: (path: string, request: Request) => Reply) {
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "partner-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const reply = url.pathname === "/api/v1/auth/me"
      ? { data: { user: { id: "owner", tenantId: "partner", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Partner Owner", email: "owner@example.test" } } }
      : handle(url.pathname, request);
    return route.fulfill({
      status: reply.status ?? 200, headers,
      json: reply.error ? { success: false, error: { message: reply.error } } : { success: true, data: reply.data ?? null },
    });
  });
  await page.setViewportSize({ width: 390, height: 840 });
}

test("saved and newly created demos use the public sign-in link", async ({ page, baseURL }) => {
  const demoUrl = "https://login.nexadly.com/login";
  const demo = {
    id: "saved-demo", tenantId: "saved-tenant", demoUrl, renewalCount: 0,
    createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    tenant: { name: "Saved demo", status: "ACTIVE", _count: { contacts: 5, users: 1 } },
  };
  const credentials = { email: "demo@example.test", password: "fixture-only-password" };
  let createRequests = 0;
  await partnerFixture(page, baseURL!, (path, request) => {
    if (path === "/api/v1/partner/demo") return { data: [demo] };
    if (path === "/api/v1/partner/demo/create" && request.method() === "POST") {
      createRequests += 1;
      return { data: { demoUrl, credentials } };
    }
    return {};
  });

  await page.goto("/partner/demos");
  await expect(page.getByRole("heading", { name: "Saved demo", exact: true })).toBeVisible();
  const links = page.getByRole("link", { name: "Open demo sign-in", exact: true });
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute("href", demoUrl);
  await expect(links).toHaveAttribute("target", "_blank");
  await expect(page.getByText(credentials.email, { exact: true })).toHaveCount(0);

  await page.getByRole("textbox", { name: "Demo account name" }).fill("New demo");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByText("Sign-in URL", { exact: true })).toBeVisible();
  await expect(page.getByText(credentials.email, { exact: true })).toBeVisible();
  await expect(links).toHaveCount(2);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute("href", demoUrl);
    await expect(link).toHaveAttribute("target", "_blank");
  }
  expect(createRequests).toBe(1);

  await page.reload();
  await expect(links).toHaveCount(1);
  await expect(page.getByText(credentials.email, { exact: true })).toHaveCount(0);
  await expect(page.getByText(credentials.password, { exact: true })).toHaveCount(0);
});

test("customer connections support business search and health filters without technical setup controls", async ({ page, baseURL }) => {
  await partnerFixture(page, baseURL!, (path) => path === "/api/v1/partner/channels" ? { data: [
    { id: "salon", name: "Salon customer", status: "ACTIVE", wabaPhoneNumber: "+919800000001", wabaBusinessName: "Salon", isConnected: true, tokenExpired: false, tokenExpiringSoon: false, _count: { conversations: 8, contacts: 12 } },
    { id: "clinic", name: "Clinic customer", status: "ACTIVE", wabaPhoneNumber: "+919800000002", wabaBusinessName: "Clinic", isConnected: true, tokenExpired: true, tokenExpiringSoon: false, _count: { conversations: 2, contacts: 6 } },
  ] } : {});
  await page.goto("/partner/channels");
  await expect(page.getByRole("heading", { name: "Customer connections", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Token", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "API keys", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Healthy", exact: true }).click();
  await expect(page.getByRole("link", { name: "Salon customer", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Clinic customer", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Need attention", exact: true }).click();
  await expect(page.getByText("Reconnect needed", { exact: true })).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Search customer connections" });
  await search.fill("9800000001");
  await expect(page.getByText("No customers match this search and filter.")).toBeVisible();
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(page.getByRole("link", { name: "Salon customer", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Clinic customer", exact: true })).toHaveCount(0);
  await expect(search).toHaveCSS("min-height", "48px");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("domain owner retries a failed settings load and uses scoped health controls on mobile", async ({ page, baseURL }) => {
  const config = {
    id: "config", hasApiToken: true, zoneId: "test-zone", autoRemediation: false,
    emailSpfInclude: null, emailDkimSelector: null, hasEmailDkimValue: false,
    emailDmarcPolicy: "none", lastTestedAt: null, lastError: null,
  };
  const now = new Date().toISOString();
  const baseline = { tenantId: "partner", partnerTenantId: null, lastObservedAt: now, recent: [] };
  let loadCount = 0;
  let settingsWrites = 0;
  let scans = 0;
  let repairs = 0;
  await partnerFixture(page, baseURL!, (path, req) => {
    switch (path) {
      case "/api/v1/partner/domains/health":
        return { data: [
          { ...baseline, domainId: "ready", domain: "app.example.test", status: "LIVE", lastOutcome: "DNS_DRIFT", failingStreak: 2 },
          { ...baseline, domainId: "new", domain: "new.example.test", status: "PENDING_DNS", lastOutcome: null, failingStreak: 0 },
          { ...baseline, domainId: "paused", domain: "paused.example.test", status: "SUSPENDED", lastOutcome: null, failingStreak: 0 },
        ] };
      case "/api/v1/partner/domains/health/last-run": return { data: { ranAt: now } };
      case "/api/v1/domains/infrastructure-config":
        if (req.method() === "PUT") {
          settingsWrites += 1;
          Object.assign(config, req.postDataJSON());
          return { data: config };
        }
        loadCount += 1;
        return loadCount === 1 ? { status: 503, error: "Settings temporarily unavailable." } : { data: config };
      case "/api/v1/domains/infrastructure-config/test": return { data: { connected: true, zone: { name: "example.test", status: "active" } } };
      case "/api/v1/domains/remediation-runs": return { data: [] };
      case "/api/v1/partner/domains/health/refresh":
        scans += 1;
        return { data: { scanned: 1, escalated: 0 } };
      case "/api/v1/partner/domains/ready/explain": return { data: { summary: "Check the CNAME.", steps: ["Open DNS records."], source: "fallback" } };
      case "/api/v1/domains/ready/remediate":
        repairs += 1;
        return { data: { id: "repair-1" } };
      default: return {};
    }
  });

  await page.goto("/partner/domains");
  await expect(page.getByRole("heading", { name: "Domain health" })).toHaveCSS("color", "rgb(232, 241, 236)");
  await expect(page.getByRole("link", { name: "Set up a domain" })).toHaveAttribute("href", "/partner/whitelabel#white-label-launch-title");
  await expect(page.getByText("Not checked", { exact: true }).locator("..")).toHaveText(/Not checked\s*2/);
  await expect(page.getByText("Healthy", { exact: true }).locator("..")).toHaveText(/Healthy\s*0/);
  await expect(page.getByRole("button", { name: "Save automation" })).toBeDisabled();
  await page.getByRole("button", { name: "Retry loading settings" }).click();
  await expect(page.getByRole("textbox", { name: "Cloudflare zone ID" })).toHaveValue("test-zone");
  await page.getByRole("checkbox", { name: "Enable auto-remediation" }).check();
  await page.getByRole("combobox", { name: "DMARC policy" }).selectOption("quarantine");
  await page.getByRole("button", { name: "Save automation" }).click();
  await expect(page.getByRole("status").filter({ hasText: "settings saved" })).toBeVisible();
  expect(settingsWrites).toBe(1);
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText("Cloudflare connected to example.test.")).toBeVisible();
  await page.getByRole("button", { name: "Refresh now" }).click();
  await expect(page.getByText("Scanned 1 domain")).toBeVisible();
  expect(scans).toBe(1);

  const results = page.getByRole("region", { name: "Domain health results" });
  expect(await results.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  const ready = results.getByRole("row").filter({ hasText: "app.example.test" });
  const paused = results.getByRole("row").filter({ hasText: "paused.example.test" });
  await expect(paused.getByRole("button", { name: "Repair DNS & SSL" })).toBeDisabled();
  await ready.getByRole("button", { name: "Explain this error" }).click();
  await expect(ready.getByText("Check the CNAME.")).toBeVisible();
  await ready.getByRole("button", { name: "Dismiss" }).click();
  await expect(ready.getByText("Check the CNAME.")).toHaveCount(0);
  page.once("dialog", (dialog) => void dialog.dismiss());
  await ready.getByRole("button", { name: "Repair DNS & SSL" }).click();
  expect(repairs).toBe(0);
  page.once("dialog", (dialog) => void dialog.accept());
  await ready.getByRole("button", { name: "Repair DNS & SSL" }).click();
  await expect(page.getByText("DNS and SSL repair ran.")).toBeVisible();
  expect(repairs).toBe(1);
});

test("partner plan controls distinguish payment, trial-plan and clipboard results", async ({ page, baseURL }) => {
  const tier = { name: "Reseller", whiteLabel: true, feePaise: 20000, termMonths: 12, basicPricePaise: 25000, fullPricePaise: 40000, freeAccounts: 3, maxTrials: 4, trialDays: 14, referralPercent: 5, referralMonths: 12, volumeDiscounts: [] };
  const fee = { feePaise: 20000, paidUntil: null, dueBy: "2027-01-01", overdue: true, canPay: true, nextPaidUntil: "2028-01-01" };
  const plans = [{ id: "basic", displayName: "Basic", partnerLevel: "BASIC" }, { id: "full", displayName: "Full", partnerLevel: "FULL" }];
  const referralLink = "https://example.test/partner-referral";
  let paid = false;
  let payRequests = 0;
  let chargesRequests = 0;
  let trialPlan: string | null = null;
  await partnerFixture(page, baseURL!, (path, req) => {
    switch (path) {
      case "/api/v1/partner/program":
        return { data: { tier, tierFee: paid ? { ...fee, paidUntil: fee.nextPaidUntil, overdue: false, canPay: false } : fee, wallet: { balanceCredits: 30000 }, domainSleep: { requiresLivePaidCustomer: true, asleep: true } } };
      case "/api/v1/partner/program/pay-tier-fee":
        payRequests += 1;
        paid = true;
        return { data: { paidUntil: fee.nextPaidUntil } };
      case "/api/v1/partner/program/signup-plan":
        if (req.method() === "PUT") trialPlan = req.postDataJSON().planId;
        return { data: { chosenPlanId: trialPlan, effectivePlanId: trialPlan ?? "basic", plans } };
      case "/api/v1/partner/account-charges":
        chargesRequests += 1;
        return chargesRequests === 1 ? { status: 503, error: "Charges temporarily unavailable." } : { data: [] };
      case "/api/v1/partner/referrals": return { data: { eligible: true, link: referralLink, referralPercent: 5, referralMonths: 12, customers: [] } };
      default: return {};
    }
  });

  await page.goto("/partner/plan");
  await expect(page.getByRole("heading", { name: "Partner plan" })).toHaveCSS("color", "rgb(232, 241, 236)");
  await expect(page.getByRole("link", { name: "White-label setup", exact: true })).toHaveAttribute("href", "/partner/whitelabel");
  await expect(page.getByRole("link", { name: "Manage customers" })).toHaveAttribute("href", "/partner/customers");
  await expect(page.getByRole("link", { name: "Wallet & recharge" })).toHaveAttribute("href", "/partner/wallet");
  await page.getByRole("button", { name: "Retry loading charges" }).click();
  await expect(page.getByText("No account charges yet.")).toBeVisible();
  await page.getByRole("combobox", { name: "Trial plan" }).selectOption("full");
  await expect(page.getByRole("combobox", { name: "Trial plan" })).toHaveValue("full");
  expect(trialPlan).toBe("full");
  await page.getByRole("combobox", { name: "Trial plan" }).selectOption("");
  await expect(page.getByRole("option", { name: "Automatic (Basic)" })).toBeAttached();

  const pay = page.getByRole("button", { name: /Pay .* from wallet/ });
  page.once("dialog", (dialog) => void dialog.dismiss());
  await pay.click();
  expect(payRequests).toBe(0);
  page.once("dialog", (dialog) => void dialog.accept());
  await pay.click();
  await expect(page.getByText(/Tier fee paid/)).toBeVisible();
  await expect(pay).toHaveCount(0);
  expect(payRequests).toBe(1);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: () => Promise.reject(new Error("clipboard blocked")),
    } });
  });
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Clipboard access failed.")).toBeVisible();
  await expect(page.getByText("Referral link copied.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Share on WhatsApp" })).toHaveAttribute("href", new RegExp(encodeURIComponent(referralLink)));
});

test("white-label owner saves readable branding and tests only saved sender settings", async ({ page, baseURL }) => {
  let branding = {
    id: "branding", brandName: "Example", primaryColor: "#0b7555", secondaryColor: "#eeeeee",
    accentColor: "#222222", fontFamily: "Inter", logoUrl: null, logoSquareUrl: null, faviconUrl: null,
  };
  let smtp = {
    host: "smtp.example.test", port: 587, secure: false, username: "mail", fromEmail: "smtp@example.test",
    fromName: "Example", enabled: true, hasPassword: true, passwordLast4: "test",
    verifiedAt: "2026-11-13", lastTestedAt: null, lastError: null, lastFailedAt: null,
  };
  let sender = { emailFromAddress: "old@example.test", emailFromName: "Example", emailDomainVerifiedAt: null };
  const portalDomain = {
    id: "customer-domain", domain: "app.example.test", status: "SSL_PENDING", portalType: "CUSTOMER", isPrimary: true,
    records: [{ type: "CNAME", host: "app.example.test", value: "customers.nexaflow.test" }],
  };
  let smtpLoads = 0;
  let smtpTests = 0;
  let senderTests = 0;
  await partnerFixture(page, baseURL!, (path, req) => {
    switch (path) {
      case "/api/v1/partner/whitelabel":
        if (req.method() === "PUT") branding = { ...branding, ...req.postDataJSON() };
        return { data: branding };
      case "/api/v1/domains": return { data: [portalDomain] };
      case "/api/v1/partner/program": return { data: { tier: { name: "White-label", whiteLabel: true, isActive: true } } };
      case "/api/v1/partner/whitelabel/profile":
        if (req.method() === "PUT" && req.postDataJSON().brandName) branding.brandName = req.postDataJSON().brandName;
        return { data: { brandName: branding.brandName } };
      case "/api/v1/partner/whitelabel/setup/customer-domain":
        return { data: { domain: portalDomain, paused: false, checkFailed: false, loginUrl: null } };
      case "/api/v1/partner/whitelabel/email-sender":
        if (req.method() === "PATCH") sender = { ...sender, ...req.postDataJSON() };
        return { data: sender };
      case "/api/v1/partner/whitelabel/email-sender/verify":
        senderTests += 1;
        return { data: { domain: "example.test", spfPresent: false, dkimPresent: true, dmarcPresent: true, verified: false, errors: ["Missing SPF provider include."] } };
      case "/api/v1/partner/whitelabel/smtp":
        if (req.method() === "PUT") {
          const patch = req.postDataJSON();
          smtp = { ...smtp, ...patch, verifiedAt: patch.host === smtp.host ? smtp.verifiedAt : null };
          return { data: smtp };
        }
        smtpLoads += 1;
        return smtpLoads === 1 ? { status: 503, error: "SMTP settings unavailable." } : { data: smtp };
      case "/api/v1/partner/whitelabel/smtp/test":
        smtpTests += 1;
        smtp = { ...smtp, verifiedAt: "2026-11-13" };
        return { data: { ok: true, config: smtp } };
      default: return {};
    }
  });

  await page.goto("/partner/whitelabel");
  await expect(page.getByRole("heading", { name: "White-label setup and domains" })).toHaveCSS("color", "rgb(232, 241, 236)");
  await page.getByRole("textbox", { name: "Primary color hex value" }).fill("#ffffff");
  await expect(page.getByText("Customer Portal", { exact: true })).toHaveCSS("color", "rgb(0, 0, 0)");
  await page.getByRole("textbox", { name: "Accent color hex value" }).fill("#000000");
  await expect(page.getByText("Upgrade", { exact: true })).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(page.getByRole("button", { name: "Primary action" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save branding" }).click();
  await expect(page.getByText(/Branding saved/)).toBeVisible();
  expect(branding.primaryColor).toBe("#ffffff");
  const listedDomain = page.getByRole("region", { name: "Custom domains" }).getByRole("listitem").filter({ hasText: "app.example.test" });
  await expect(listedDomain).toBeVisible();
  await expect(listedDomain).toContainText(/customer\s*·\s*primary/i);
  await expect(listedDomain).toContainText("SSL pending");
  const publicProfile = page.getByRole("region", { name: "Sign-in page and support contacts" });
  await publicProfile.getByRole("textbox", { name: "Brand name" }).fill("Updated name");
  await publicProfile.getByRole("button", { name: "Save sign-in page" }).click();
  await expect(page.getByRole("region", { name: "Set up your branded customer portal" }).getByRole("textbox", { name: "Brand name" })).toHaveValue("Updated name");

  await page.getByRole("button", { name: "Retry loading email server settings" }).click();
  const emailServer = page.getByRole("region", { name: "Your own email server (SMTP)" });
  await emailServer.getByLabel("Server (host)").fill("new-smtp.example.test");
  await emailServer.getByLabel("Send a test email to").fill("recipient@example.test");
  await expect(emailServer.getByRole("button", { name: "Send test" })).toBeDisabled();
  await emailServer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(emailServer.getByText("Send a test email before enabling")).toBeVisible();
  expect(smtp.enabled).toBe(false);
  await emailServer.getByRole("button", { name: "Send test" }).click();
  await expect(emailServer.getByText(/Test email sent to recipient/)).toBeVisible();
  expect(smtpTests).toBe(1);
  await emailServer.getByRole("checkbox", { name: /Send emails through this server/ }).check();
  await emailServer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(emailServer.getByText(/emails for you and your customers go through your server/)).toBeVisible();
  expect(smtp.enabled).toBe(true);

  await page.getByLabel("Sender Email Address").fill("new@example.test");
  const verify = page.getByRole("button", { name: "Verify sender DNS" });
  await expect(verify).toBeDisabled();
  await page.getByRole("button", { name: "Save Email Settings" }).click();
  await verify.click();
  await expect(page.getByText("Missing SPF provider include.")).toBeVisible();
  await expect(page.getByText("DMARC: Present")).toBeVisible();
  expect(senderTests).toBe(1);
});
