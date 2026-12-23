import { expect, test } from "@playwright/test";

const accountId = "youtube-account";
const channelId = `UC${"a".repeat(22)}`;
const cases = [
  { label: "Social publishing", route: "/social", button: "Connect YouTube", endpoint: "/api/v1/social/youtube/oauth/start" },
  { label: "YouTube publishing", route: "/youtube", button: "Connect YouTube channel", endpoint: "/api/v1/social/youtube/oauth/start" },
  { label: "comment automation", route: "/social/comment-replies", button: "Authorize YouTube comment access", endpoint: `/api/v1/social/comment-automation/accounts/${accountId}/authorize` },
  { label: "live chat", route: "/youtube?tab=live", button: "Authorize live-chat access", endpoint: `/api/v1/youtube/live-chat/accounts/${accountId}/authorize` },
];

for (const entry of cases) test(`${entry.label} retains browser binding credentials before verified Google consent`, async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const starts: string[] = [];
  let credentialMode: string | undefined;
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "youtube-handoff-fixture");
    const original = window.fetch;
    window.fetch = (input, init) => {
      if (init?.method === "POST" && /\/(?:start|authorize)$/.test(String(input))) sessionStorage.setItem("youtube-start-credentials", init.credentials ?? "default");
      return original(input, init);
    };
  });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (url.origin === "https://accounts.google.com") return route.fulfill({ contentType: "text/html", body: "<h1>Google consent fixture</h1>" });
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" }, products: { social_scheduling: true } });
    const account = { id: accountId, platform: "YOUTUBE", externalId: channelId, channelId, handle: "Our channel", status: "CONNECTED", hasToken: true, canAuthorize: true, available: false, reason: "AUTHORIZATION_REQUIRED", settings: null, rules: [] };
    if (path === "/api/v1/youtube/live-chat") return ok({ featureEnabled: true, oauthReady: true, canManage: true, accounts: [account], settings: [], receipts: [] });
    if (path === "/api/v1/social/comment-automation") return ok({ featureEnabled: true, canManage: true, accounts: [account], receipts: [] });
    if (path === "/api/v1/social/accounts") return ok([account]);
    if (path === "/api/v1/social/posts") return ok([]);
    if (path.endsWith("/youtube/oauth/enabled")) return ok({ enabled: true });
    if (path.endsWith("/linkedin/oauth/enabled")) return ok({ enabled: false });
    if (request.method() === "POST") {
      starts.push(path);
      credentialMode = await page.evaluate(() => sessionStorage.getItem("youtube-start-credentials") ?? undefined);
      return ok({ authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?client_id=fixture&state=opaque" });
    }
    return ok(null);
  });
  await page.goto(entry.route);
  await page.getByRole("button", { name: entry.button, exact: true }).click();
  await expect(page).toHaveURL(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  expect(credentialMode).toBe("include");
  expect(starts).toEqual([entry.endpoint]);
});
