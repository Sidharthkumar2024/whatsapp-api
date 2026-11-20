import { callAccount, callRequest, callTokenClaims } from "./callAccount";
import { api, refreshAccessToken, tokenStore } from "./api";
import { fromByteArray } from "base64-js";
jest.mock("./api", () => ({ api: { requestOnce: jest.fn() }, refreshAccessToken: jest.fn(), tokenStore: { getAccess: jest.fn() } }));
const account = callAccount({ id: "user-a", tenantId: "tenant-a", role: "AGENT" })!;
const jwt = (claims: object) => `header.${fromByteArray(Uint8Array.from(JSON.stringify(claims), char => char.charCodeAt(0))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_")}.fixture`;
const token = (userId = "user-a", exp = Date.now() / 1000 + 300) => jwt({ userId, tenantId: "tenant-a", role: "AGENT", exp });
beforeEach(() => { jest.clearAllMocks(); jest.mocked(api.requestOnce).mockResolvedValue({ active: true }); });
it("rejects malformed, impersonated and unsupported role identities", () => {
  expect(callTokenClaims("bad")).toBeNull(); expect(callTokenClaims(jwt({ userId: "u", tenantId: "t", role: "SUPER_ADMIN", exp: 9999999999 }))).toBeNull();
  expect(callTokenClaims(jwt({ userId: "u", tenantId: "t", role: "AGENT", exp: 9999999999, actorUserId: "support" }))).toBeNull();
});
it("does not dispatch when the stored bearer belongs to a different account", async () => {
  jest.mocked(tokenStore.getAccess).mockResolvedValue(token("other-user"));
  await expect(callRequest(account, () => true, "post", "/calls/claim", {})).rejects.toThrow("account changed"); expect(api.requestOnce).not.toHaveBeenCalled();
});
it("refreshes before a long-running call command and pins only the fresh same-account bearer", async () => {
  jest.mocked(tokenStore.getAccess).mockResolvedValue(token("user-a", Date.now() / 1000 + 5)); const fresh = token();
  jest.mocked(refreshAccessToken).mockResolvedValue({ accessToken: fresh, refreshToken: "fixture-refresh" });
  await callRequest(account, () => true, "post", "/calls/heartbeat", {});
  expect(refreshAccessToken).toHaveBeenCalledTimes(1); expect(api.requestOnce).toHaveBeenCalledWith("post", "/calls/heartbeat", {}, fresh, expect.any(Function));
});
it("rejects an account change while refresh is pending without replaying signalling", async () => {
  let finish!: (value: { accessToken: string; refreshToken: string }) => void, current = true;
  jest.mocked(tokenStore.getAccess).mockResolvedValue(token("user-a", 1));
  jest.mocked(refreshAccessToken).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const result = callRequest(account, () => current, "post", "/calls/accept", {}); await Promise.resolve(); current = false;
  finish({ accessToken: token("other-user"), refreshToken: "fixture" });
  await expect(result).rejects.toThrow("Sign in again"); expect(api.requestOnce).not.toHaveBeenCalled();
});
