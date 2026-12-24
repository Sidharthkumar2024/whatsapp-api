import { expect, test, type Page, type Route } from "@playwright/test";

type PlatformRole = "OWNER" | "OPERATIONS" | "FINANCE" | "AUDITOR";
const timestamp = "2026-11-14T08:30:00.000Z";

async function fixture(page: Page, baseURL: string, role: PlatformRole, handle: (
  route: Route,
  path: string,
  respond: (data: unknown, status?: number) => Promise<void>,
) => Promise<void>) {
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => localStorage.setItem("nx_access", "local-admin-fixture"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const respond = (data: unknown, status = 200) => route.fulfill({
      status, headers, json: status < 400 ? { success: true, data } : { success: false, error: { message: data } },
    });
    if (url.pathname === "/api/v1/auth/me") {
      return respond({ user: { id: "operator", tenantId: "platform", role: "SUPER_ADMIN", platformRole: role, name: "Platform operator", email: "operator@example.test" } });
    }
    if (url.pathname.startsWith("/api/v1/admin/")) return handle(route, url.pathname, respond);
    return respond("Outside local fixture.", 404);
  });
}

test("Platform Health preserves independent checks and refreshes every queue action", async ({ page, baseURL }) => {
  const jobs = ["failed-1", "failed-2", "failed-3", "failed-4"];
  const writes: Array<{ path: string; body?: unknown }> = [];
  let securityUnavailable = true;
  let completed = 2;
  await fixture(page, baseURL!, "OWNER", async (route, path, respond) => {
    const request = route.request();
    if (path === "/api/v1/admin/health") {
      return respond({ overall: "ok", checkedAt: timestamp, services: [{ name: "redis", status: "ok", latencyMs: 4 }] });
    }
    if (path === "/api/v1/admin/server-security") {
      if (securityUnavailable) return respond("Server metrics temporarily unavailable.", 503);
      return respond({
        checkedAt: timestamp, memory: { source: "host", usagePercent: 47, usedBytes: 64, totalBytes: 128 },
        disk: { path: "/", usagePercent: 37, availableBytes: 1024 },
        uptime: { processSeconds: 3600, hostSeconds: 7200 },
        connections: { realtimeClients: 4 }, runtime: { cpuCount: 8, node: "24" },
        alerts: [], suspicious: [], posture: [], note: "",
      });
    }
    if (path === "/api/v1/admin/queues") {
      return respond({ checkedAt: timestamp, queues: [
        { name: "campaign-dispatch", waiting: 1, active: 0, delayed: 0, failed: jobs.length, completed },
        { name: "flow-dispatch", waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0 },
      ] });
    }
    if (path.endsWith("/failed")) {
      return respond({ queue: "campaign-dispatch", checkedAt: timestamp, jobs: jobs.map((id) => ({
        id, name: "campaign job", attemptsMade: 1, attempts: 3, failedReason: "Local fixture failure", finishedOn: timestamp,
        dataPreview: "{}", stacktrace: [],
      })) });
    }
    const body = request.postDataJSON();
    writes.push({ path, body: body ?? undefined });
    if (path.endsWith("/retry-failed")) {
      jobs.shift();
      return respond({ retried: 1, failed: 0 });
    }
    if (path.endsWith("/clean")) {
      const removed = body.state === "failed" ? jobs.splice(0).length : completed;
      if (body.state === "completed") completed = 0;
      return respond({ removed });
    }
    const id = path.split("/").at(path.endsWith("/retry") ? -2 : -1)!;
    if (jobs.includes(id)) jobs.splice(jobs.indexOf(id), 1);
    return respond({});
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/platform-health");
  const main = page.getByRole("main");
  const queue = main.getByRole("row", { name: /Campaign Dispatch/ });
  await expect(main.getByText("Operational")).toBeVisible();
  await expect(main.getByRole("alert")).toContainText("Server metrics temporarily unavailable");
  await expect(queue).toBeVisible();
  expect(await main.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThan(2);
  securityUnavailable = false;
  await main.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(main.getByText("47%")).toBeVisible();
  await expect(main.getByRole("alert")).toHaveCount(0);

  const search = main.getByRole("searchbox", { name: "Search queues" });
  await search.fill("flow");
  await expect(queue).toBeHidden();
  await expect(main.getByRole("row", { name: /Flow Dispatch/ })).toBeVisible();
  await search.clear();
  const failures = main.getByRole("checkbox", { name: "Queues with failures" });
  await failures.check();
  await expect(main.getByRole("row", { name: /Flow Dispatch/ })).toBeHidden();
  await failures.uncheck();

  await queue.getByRole("button", { name: "View failed" }).click();
  const panel = main.getByRole("region", { name: /Failed Jobs/ });
  await expect(panel.getByRole("article")).toHaveCount(4);
  await queue.getByRole("button", { name: "Retry failed" }).click();
  expect(writes).toHaveLength(0);
  page.on("dialog", (dialog) => dialog.accept());
  await queue.getByRole("button", { name: "Retry failed" }).click();
  await expect(panel.getByRole("article")).toHaveCount(3);
  await expect(main.getByRole("status")).toContainText("queued 1 jobs");
  expect(writes[0].body).toEqual({ count: 4 });

  await panel.getByRole("article").filter({ hasText: "failed-2" }).getByRole("button", { name: "Retry job" }).click();
  await expect(panel.getByRole("article")).toHaveCount(2);
  await panel.getByRole("article").filter({ hasText: "failed-3" }).getByRole("button", { name: "Remove job" }).click();
  await expect(panel.getByRole("article")).toHaveCount(1);
  await queue.getByRole("button", { name: "Clean failed" }).click();
  await expect(panel.getByText("No failed jobs found for this queue.")).toBeVisible();
  await expect(queue.getByRole("button", { name: "View failed" })).toBeDisabled();
  await queue.getByRole("button", { name: "Clean completed" }).click();
  await expect(queue.getByRole("button", { name: "Clean completed" })).toBeDisabled();
  await expect(main.getByRole("status")).toContainText("removed 2 completed jobs");
  await panel.getByRole("button", { name: "Close" }).click();
  await expect(panel).toHaveCount(0);
  expect(writes.map((write) => write.path.split("/").at(-1))).toEqual(["retry-failed", "retry", "failed-3", "clean", "clean"]);
});

function partners() {
  return [
    {
      id: "agency-a", name: "Acme Reseller", status: "ACTIVE",
      tier: { id: "paid", name: "White-label", feePaise: 150000, maxTrials: 5, requiresLivePaidCustomer: true },
      fee: { feePaise: 150000, paidUntil: "2026-11-13T19:00:00.000Z", dueBy: null, overdue: true },
      livePaidCustomers: 0, openTrials: 2, domain: { liveDomains: 1, asleep: true, asleepSince: timestamp, sleepsAt: null as string | null },
      smtp: { state: "on", failing: true, lastError: "SMTP disconnected" }, walletBalancePaise: 10000,
      referredCustomers: 2, attention: ["Custom domain is asleep", "Tier fee overdue"],
    },
    {
      id: "agency-b", name: "Bright Agency", status: "ACTIVE",
      tier: null, fee: { feePaise: 0, paidUntil: null, dueBy: null, overdue: false },
      livePaidCustomers: 1, openTrials: 0, domain: { liveDomains: 0, asleep: false, asleepSince: null, sleepsAt: null },
      smtp: { state: "none", failing: false, lastError: null }, walletBalancePaise: null,
      referredCustomers: 0, attention: [],
    },
  ];
}

test("Partner Health filters the portfolio and saves only confirmed domain and fee updates", async ({ page, baseURL }) => {
  const rows = partners();
  const acme = rows[0];
  const writes: string[] = [];
  let listUnavailable = true;
  await fixture(page, baseURL!, "OWNER", async (route, path, respond) => {
    if (path === "/api/v1/admin/partner-health") {
      if (listUnavailable) return respond("Partner health temporarily unavailable.", 503);
      return respond(rows);
    }
    if (path.endsWith("/domain-countdown")) {
      writes.push("domain");
      acme.domain.asleep = false;
      acme.domain.sleepsAt = "2027-01-15T10:00:00.000Z";
      return respond({ sleepsAt: acme.domain.sleepsAt });
    }
    if (path.endsWith("/tier-fee")) {
      writes.push("fee");
      const { paidUntil } = route.request().postDataJSON();
      acme.fee.paidUntil = `${paidUntil}T18:29:59.999Z`;
      return respond({ paidUntil: acme.fee.paidUntil });
    }
    return respond("Outside local fixture.", 404);
  });
  await page.goto("/partner-health");
  const main = page.getByRole("main");
  const acmeRow = main.getByRole("row").filter({ hasText: "Acme Reseller" });
  const brightRow = main.getByRole("row").filter({ hasText: "Bright Agency" });
  await expect(main.getByRole("alert")).toContainText("temporarily unavailable");
  listUnavailable = false;
  await main.getByRole("button", { name: "Refresh partner health" }).click();
  await expect(acmeRow.getByRole("link", { name: "Open partner", exact: true })).toHaveAttribute("href", "/tenants/agency-a");
  await expect(brightRow).toHaveCount(0);
  await main.getByRole("button", { name: "All partners (2)" }).click();
  await expect(brightRow.getByRole("link", { name: "Open partner", exact: true })).toBeVisible();
  await expect(brightRow.getByRole("link", { name: "Open partner", exact: true })).toHaveAttribute("href", "/tenants/agency-b");
  const search = main.getByRole("searchbox", { name: "Search partners" });
  await search.fill("missing");
  await expect(main.getByText("No partners match your search.")).toBeVisible();
  await search.clear();
  await main.getByRole("button", { name: "Needs attention (1)" }).click();
  await expect(brightRow).toHaveCount(0);

  const date = main.getByLabel("Tier fee paid until for Acme Reseller");
  const save = main.getByRole("button", { name: "Save fee date" });
  await expect(date).toHaveValue("2026-11-14");
  await expect(save).toBeDisabled();
  await date.fill("2027-01-15");
  await date.press("Tab");
  await expect(save).toBeEnabled();
  expect(writes).toHaveLength(0);
  await save.click();
  expect(writes).toHaveLength(0);
  page.on("dialog", (dialog) => dialog.accept());
  await save.click();
  await expect(main.getByRole("status")).toContainText("tier fee paid until 2027-01-15");
  await expect(save).toBeDisabled();
  await main.getByRole("button", { name: "Wake domain" }).click();
  await expect(main.getByRole("status")).toContainText("domain open");
  await main.getByRole("button", { name: "Restart countdown" }).click();
  await expect(main.getByRole("button", { name: "Restart countdown" })).toBeEnabled();
  expect(writes).toEqual(["fee", "domain", "domain"]);
});

for (const [role, domain, fee] of [["OPERATIONS", true, false], ["FINANCE", false, true], ["AUDITOR", false, false]] as const) {
  test(`Partner Health shows the actions permitted for ${role}`, async ({ page, baseURL }) => {
    await fixture(page, baseURL!, role, async (_route, path, respond) =>
      path === "/api/v1/admin/partner-health" ? respond(partners()) : respond("Outside local fixture.", 404));
    await page.goto("/partner-health");
    const main = page.getByRole("main");
    const partner = main.getByRole("row").filter({ hasText: "Acme Reseller" });
    await expect(partner.getByRole("link", { name: "Open partner", exact: true })).toBeVisible();
    await expect(partner.getByRole("link", { name: "Open partner", exact: true })).toHaveAttribute("href", "/tenants/agency-a");
    await expect(partner.getByRole("button", { name: "Wake domain" })).toHaveCount(domain ? 1 : 0);
    await expect(partner.getByRole("button", { name: "Save fee date" })).toHaveCount(fee ? 1 : 0);
  });
}

test("Platform Operations retries the same request, handles approval and validates a dry run", async ({ page, baseURL }) => {
  type Operation = ReturnType<typeof operation>;
  function operation(id: string, requester = "someone-else") {
    return {
      id, type: "BACKUP", mode: "DRY_RUN", environment: "staging",
      reason: id === "approve" ? "Scheduled recovery readiness test" : "Discard this outdated request",
      status: "PENDING_APPROVAL", requestedByUserId: requester, createdAt: timestamp,
      targetVersion: null as string | null, backupRef: null as string | null,
      approvedAt: null as string | null, dispatchedAt: null as string | null, externalRunId: null,
      plan: { safeguards: ["Verify a clean backup"], steps: ["Check recovery coverage"] }, result: null as unknown,
    };
  }
  const items: Operation[] = [operation("approve"), operation("cancel", "operator")];
  const requests: Array<{ idempotencyKey: string; type: string; environment: string; mode: string; backupRef?: string; targetVersion?: string }> = [];
  let created = false;
  await fixture(page, baseURL!, "OPERATIONS", async (route, path, respond) => {
    const request = route.request();
    if (path === "/api/v1/admin/platform-operations" && request.method() === "GET") return respond(items);
    if (path === "/api/v1/admin/platform-operations") {
      const data = request.postDataJSON();
      requests.push(data);
      if (!created) {
        created = true;
        items.push({ ...operation("new", "operator"), ...data });
        return respond("Connection interrupted after saving.", 503);
      }
      return respond(items.at(-1));
    }
    const [id, action] = path.split("/").slice(-2);
    const row = items.find((item) => item.id === id)!;
    if (action === "approve") Object.assign(row, { status: "APPROVED", approvedAt: timestamp });
    if (action === "cancel") row.status = "CANCELLED";
    if (action === "dispatch") Object.assign(row, { status: "SUCCEEDED", dispatchedAt: timestamp, result: { validated: true } });
    return respond(row);
  });
  await page.goto("/platform-operations");
  await page.getByRole("heading", { name: "Backup, recovery & deployment" }).waitFor();
  const operations = page.getByRole("region", { name: "Recent operations" });
  await operations.getByRole("button", { name: "Refresh operations" }).click();
  const own = operations.getByRole("article").filter({ hasText: "Discard this outdated request" });
  await expect(own.getByText("Awaiting another operator")).toBeVisible();
  await expect(own.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await own.getByRole("button", { name: "Cancel" }).click();
  await expect(own.getByText("CANCELLED", { exact: true })).toBeVisible();

  const approval = operations.getByRole("article").filter({ hasText: "Scheduled recovery readiness test" });
  await approval.getByRole("button", { name: "Approve" }).click();
  await expect(approval.getByText("APPROVED", { exact: true })).toBeVisible();
  await approval.getByRole("button", { name: "Validate dry-run" }).click();
  await expect(approval.getByText("SUCCEEDED", { exact: true })).toBeVisible();
  await approval.getByText("Operation evidence").click();
  await expect(approval.getByText('"validated": true', { exact: false })).toBeVisible();

  const submit = page.getByRole("button", { name: "Create approval request" });
  await expect(submit).toBeDisabled();
  await page.getByRole("combobox", { name: "Operation", exact: true }).selectOption("RESTORE");
  await page.getByLabel("Verified backup reference").fill("backup://fixture");
  await page.getByRole("combobox", { name: "Operation", exact: true }).selectOption("DEPLOY");
  await page.getByLabel("Release / commit SHA").fill("candidate-sha");
  await page.getByLabel("Business reason").fill("Check local approval request handling");
  await page.getByRole("combobox", { name: "Mode", exact: true }).selectOption("LIVE");
  await page.getByRole("combobox", { name: "Environment", exact: true }).selectOption("production");
  await expect(submit).toBeDisabled();
  await page.getByLabel(/Type DEPLOY production/).fill("DEPLOY production");
  await expect(submit).toBeEnabled();
  await page.getByRole("combobox", { name: "Mode", exact: true }).selectOption("DRY_RUN");
  await page.getByRole("combobox", { name: "Environment", exact: true }).selectOption("staging");
  await submit.click();
  await expect(page.getByRole("alert").filter({ hasText: "Connection interrupted" })).toBeVisible();
  await submit.click();
  await expect(page.getByRole("status")).toContainText("Deploy request created");
  await expect(operations.getByText("Release candidate-sha")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(requests[0]).toMatchObject({ type: "DEPLOY", environment: "staging", mode: "DRY_RUN", targetVersion: "candidate-sha" });
  expect(requests[0]).not.toHaveProperty("backupRef");
  expect(requests[0]).not.toHaveProperty("confirmation");
});
