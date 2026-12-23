import { expect, test, type Locator, type Page, type Request } from "@playwright/test";

type Reply = { data?: unknown; status?: number; error?: string };

async function expectReadableHeading(heading: Locator) {
  await expect(heading).toBeVisible();
  // Colours fade for a moment after the theme changes, so read them until they settle.
  await expect.poll(() => heading.evaluate(element => {
    let background = "rgb(255, 255, 255)";
    let parent: Element | null = element;
    while (parent) {
      const color = getComputedStyle(parent).backgroundColor;
      if (color !== "transparent" && color !== "rgba(0, 0, 0, 0)") {
        background = color;
        break;
      }
      parent = parent.parentElement;
    }
    const luminance = (color: string) => {
      const [r, g, b] = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(value => {
        const channel = Number(value) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const text = luminance(getComputedStyle(element).color);
    const surface = luminance(background);
    return (Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05);
  })).toBeGreaterThanOrEqual(4.5);
}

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

test("a reseller reserves an address explicitly and keeps the canonical sign-in until DNS is ready", async ({ page, baseURL }) => {
  test.setTimeout(60_000);
  let reserved = false; const writes: string[] = [];
  await partnerFixture(page, baseURL!, (path, request) => {
    if (path === "/api/v1/partner/program") return { data: { tier: { code: "RESELLER", name: "Reseller", whiteLabel: false, feePaise: 0, termMonths: 12, basicPricePaise: 1000, fullPricePaise: 2000, freeAccounts: 0, maxTrials: 2, trialDays: 7, volumeDiscounts: [] }, wallet: { balanceCredits: 0 }, prices: { BASIC: { chargedPaise: 1000 }, FULL: { chargedPaise: 2000 } } } };
    if (path === "/api/v1/partner/program/managed-subdomain") {
      if (request.method() === "POST") { writes.push(path); reserved = true; }
      return { data: { status: reserved ? "PENDING_INFRASTRUCTURE" : "NOT_RESERVED", hostname: reserved ? "reseller-fixture.nexadly.com" : null, loginUrl: "https://login.nexadly.com/login" } };
    }
    if (["/api/v1/partner/account-charges", "/api/v1/partner/referrals"].includes(path)) return { data: [] };
    return {};
  });
  await page.goto("/partner/plan", { waitUntil: "domcontentloaded", timeout: 30_000 });
  const address = page.getByRole("region", { name: "Reseller sign-in address", exact: true });
  await expect(address.getByRole("button", { name: "Reserve address", exact: true })).toBeVisible({ timeout: 20_000 });
  expect(writes).toHaveLength(0);
  await address.getByRole("button", { name: "Reserve address", exact: true }).click();
  await expect(address.getByRole("status")).toContainText("DNS, HTTPS and portal routing are pending");
  await expect(address.getByRole("link", { name: "Open Nexadly sign-in", exact: true })).toHaveAttribute("href", "https://login.nexadly.com/login");
  await expect(address.getByRole("link", { name: "Open reseller sign-in", exact: true })).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("customer connections support business search and health filters without technical setup controls", async ({ page, baseURL }) => {
  await partnerFixture(page, baseURL!, (path) => path === "/api/v1/partner/channels" ? { data: [
    { id: "salon", name: "Salon customer", status: "ACTIVE", wabaPhoneNumber: "+919800000001", wabaBusinessName: "Salon", isConnected: true, tokenExpired: false, tokenExpiringSoon: false, _count: { conversations: 8, contacts: 12 } },
    { id: "clinic", name: "Clinic customer", status: "ACTIVE", wabaPhoneNumber: "+919800000002", wabaBusinessName: "Clinic", isConnected: true, tokenExpired: true, tokenExpiringSoon: false, _count: { conversations: 2, contacts: 6 } },
  ] } : {});
  await page.goto("/partner/channels");
  await expect(page.getByRole("heading", { name: "Customer connections", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Token", exact: true })).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link", { name: "API keys", exact: true })).toHaveCount(0);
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
  await expectReadableHeading(page.getByRole("heading", { name: "Domain health" }));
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
  const tier = { id: "tier-1", name: "Reseller", whiteLabel: true, feePaise: 20000, termMonths: 12, basicPricePaise: 25000, fullPricePaise: 40000, freeAccounts: 3, maxTrials: 4, trialDays: 14, referralPercent: 5, referralMonths: 12, volumeDiscounts: [] };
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
        expect(req.postDataJSON()).toEqual({ tierId: tier.id, amountPaise: fee.feePaise, termMonths: tier.termMonths, paidUntil: null });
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
  await expectReadableHeading(page.getByRole("heading", { name: "Partner plan" }));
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

  const pay = page.getByRole("button", { name: /Buy now .* from wallet/ });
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

test("purchase and domain alerts remain readable in light and dark appearances", async ({ page, baseURL }) => {
  const tier = { id: "tier-1", name: "White-label", whiteLabel: true, isActive: true, feePaise: 20000, termMonths: 12,
    basicPricePaise: 25000, fullPricePaise: 40000, freeAccounts: 0, maxTrials: 4, trialDays: 14, referralPercent: 0, referralMonths: 0, volumeDiscounts: [] };
  const domainSleep = { requiresLivePaidCustomer: true, asleep: true, sleepsAt: "2027-01-01" };
  let payments = 0;
  await partnerFixture(page, baseURL!, (path) => {
    if (path === "/api/v1/partner/program") return { data: { tier, domainSleep,
      tierFee: { feePaise: 20000, paidUntil: null, overdue: true, canPay: true, firstPaymentRequired: true },
      activationPolicy: { enabled: true, graceDays: 14 }, wallet: { balanceCredits: 30000 },
    } };
    if (path === "/api/v1/partner/account-charges") return { data: [] };
    if (path === "/api/v1/partner/program/pay-tier-fee") payments += 1;
    return {};
  });

  for (const asleep of [true, false]) {
    domainSleep.asleep = asleep;
    await page.goto("/partner/plan");
    for (const appearance of ["Light", "Dark"]) {
      await test.step(`${appearance} · domain ${asleep ? "paused" : "pause warning"}`, async () => {
        await page.getByRole("button", { name: "Appearance", exact: true }).click();
        await page.getByRole("button", { name: appearance, exact: true }).click();
        await expect(page.locator(".nx-partner-shell")).toHaveAttribute("data-portal-appearance", appearance.toLowerCase());
        const fee = page.getByRole("region", { name: "Tier fee · ₹200 per 12 months" });
        await expectReadableHeading(fee.getByRole("heading"));
        await expectReadableHeading(fee.getByText(/Buy your first term/));
        await expectReadableHeading(fee.getByRole("link", { name: "Recharge wallet" }));
        await expectReadableHeading(fee.getByRole("button", { name: "Buy now · ₹200 from wallet" }));
        const domain = page.getByRole("status").filter({ hasText: asleep ? "Your custom domain is paused" : "Your custom domain pauses on" });
        await expectReadableHeading(domain.getByRole("heading"));
        await expectReadableHeading(domain.getByRole("paragraph"));
        await expectReadableHeading(domain.getByRole("link", { name: "Manage customers" }));
        await expectReadableHeading(page.getByRole("status").filter({ hasText: "New customer accounts must be activated" }));
      });
    }
  }
  expect(payments).toBe(0);
});

test("unpaid White-label owners see purchase steps before protected setup requests", async ({ page, baseURL }) => {
  const protectedRequests: string[] = [];
  await partnerFixture(page, baseURL!, path => {
    if (path === "/api/v1/partner/program") return { data: {
      tier: { name: "White-label", whiteLabel: true, isActive: true },
      tierFee: { firstPaymentRequired: true, feePaise: 1_999_900 },
    } };
    if (path.startsWith("/api/v1/partner/whitelabel") || path === "/api/v1/domains") protectedRequests.push(path);
    return {};
  });
  await page.goto("/partner/whitelabel");
  await expect(page.getByRole("heading", { name: "Buy your White-label plan to begin" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Buy plan", exact: true })).toHaveAttribute("href", "/partner/plan");
  await expect(page.getByRole("link", { name: "Recharge wallet", exact: true })).toHaveAttribute("href", "/partner/wallet");
  await expect(page.getByRole("textbox", { name: "Logo URL", exact: true })).toHaveCount(0);
  expect(protectedRequests).toEqual([]);
});

test("White-label setup fails closed when the plan check fails and can retry", async ({ page, baseURL }) => {
  let planCheckUnavailable = true;
  let protectedRequests = 0;
  await partnerFixture(page, baseURL!, path => {
    if (path === "/api/v1/partner/program") {
      return planCheckUnavailable ? { status: 503, error: "Plan check unavailable." } : { data: {
        tier: { name: "White-label", whiteLabel: true, isActive: true }, tierFee: { firstPaymentRequired: true },
      } };
    }
    if (path.startsWith("/api/v1/partner/whitelabel") || path === "/api/v1/domains") protectedRequests += 1;
    return {};
  });
  await page.goto("/partner/whitelabel");
  await expect(page.getByRole("heading", { name: "Your plan could not load" })).toBeVisible();
  // Both the shell and setup screen read the program. Availability changes
  // on an explicit retry, independent of which initial request arrives first.
  planCheckUnavailable = false;
  await page.getByRole("button", { name: "Retry plan check" }).click();
  await expect(page.getByRole("heading", { name: "Buy your White-label plan to begin" })).toBeVisible();
  expect(protectedRequests).toBe(0);
});

test("changed plan fee refreshes the quote and requires a second payment confirmation", async ({ page, baseURL }) => {
  const tier = { id: "tier-1", name: "White-label", whiteLabel: true, isActive: true, feePaise: 20000, termMonths: 12,
    basicPricePaise: 25000, fullPricePaise: 40000, freeAccounts: 0, maxTrials: 4, trialDays: 14, referralPercent: 0, referralMonths: 0, volumeDiscounts: [] };
  const fee = { feePaise: 20000, paidUntil: null, dueBy: null, overdue: true, canPay: true, nextPaidUntil: "2028-01-01", firstPaymentRequired: true };
  const payments: unknown[] = [];
  let paid = false;
  await partnerFixture(page, baseURL!, (path, req) => {
    switch (path) {
      case "/api/v1/partner/program": return { data: { tier, wallet: { balanceCredits: 100000 }, tierFee: paid ? { ...fee, paidUntil: fee.nextPaidUntil, canPay: false, firstPaymentRequired: false, overdue: false } : fee } };
      case "/api/v1/partner/account-charges": return { data: [] };
      case "/api/v1/partner/program/pay-tier-fee":
        payments.push(req.postDataJSON());
        if (payments.length === 1) {
          fee.feePaise = 25000;
          return { status: 409, error: "Your partner plan terms changed. Review the price before paying." };
        }
        paid = true;
        return { data: { paidUntil: fee.nextPaidUntil } };
      default: return {};
    }
  });
  await page.goto("/partner/plan");
  await expect(page.getByRole("button", { name: "Buy now · ₹200 from wallet" })).toBeVisible();
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "Buy now · ₹200 from wallet" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "terms changed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Buy now · ₹250 from wallet" })).toBeVisible();
  expect(payments).toHaveLength(1);
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "Buy now · ₹250 from wallet" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tier fee paid" })).toBeVisible();
  expect(payments).toEqual([
    { tierId: tier.id, amountPaise: 20000, termMonths: 12, paidUntil: null },
    { tierId: tier.id, amountPaise: 25000, termMonths: 12, paidUntil: null },
  ]);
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
  await expectReadableHeading(page.getByRole("heading", { name: "White-label setup and domains" }));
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
