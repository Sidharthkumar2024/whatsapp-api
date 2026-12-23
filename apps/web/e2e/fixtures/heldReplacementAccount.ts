import type { Page } from "@playwright/test";

/** A replacement account has no resource access until a fresh identity response. */
export async function holdReplacementAccount(page: Page, baseURL: string, role = "BUSINESS_ADMIN") {
  const user = { id: "replacement-operator", tenantId: "replacement-workspace", role, name: "Replacement operator", email: "replacement@example.test" };
  const token = `fixture.${Buffer.from(JSON.stringify({ userId: user.id, tenantId: user.tenantId, role, authSessionVersion: 1,
    exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.fixture-signature`;
  const state = { identityReads: 0, resourceRequests: [] as Array<{ method: string; path: string }> };
  let releaseVerification = () => undefined as void;
  const gate = new Promise<void>(resolve => { releaseVerification = resolve; });
  const headers = { "Access-Control-Allow-Origin": new URL(baseURL).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS" };
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    if (request.headers().authorization !== `Bearer ${token}`) return route.fallback();
    const path = new URL(request.url()).pathname;
    if (path === "/api/v1/auth/me") {
      state.identityReads += 1; await gate;
      return route.fulfill({ headers, json: { success: true, data: { user, access: null, features: {}, products: {} } } }).catch(() => undefined);
    }
    state.resourceRequests.push({ method: request.method(), path });
    return route.fulfill({ status: 403, headers, json: { success: false, error: { code: "UNVERIFIED_REPLACEMENT", message: "The replacement identity has not been verified." } } }).catch(() => undefined);
  });
  return { token, state, releaseVerification };
}
