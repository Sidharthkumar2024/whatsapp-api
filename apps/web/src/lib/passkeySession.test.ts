import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tokenStore } from "./api";
import { beginPasskeySignIn, verifyPasskeyFactor, resendPasskeyFactor, addPasskey } from "./passkeys";
const ceremony = vi.hoisted(() => ({ authenticate: vi.fn(), register: vi.fn() }));
vi.mock("@simplewebauthn/browser", () => ({ startAuthentication: ceremony.authenticate, startRegistration: ceremony.register }));
const access = (userId: string) => "h." + Buffer.from(JSON.stringify({ userId, tenantId: userId, role: "BUSINESS_ADMIN", exp: Math.floor(Date.now()/1000)+900 })).toString("base64url") + ".s";
const json = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200 });
beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("window", { location: { origin: "https://portal.example.test" }, localStorage: {
    getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key),
  }, atob: (s: string) => Buffer.from(s, "base64").toString("binary"), dispatchEvent: () => true });
  ceremony.authenticate.mockReset(); ceremony.register.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); });
it.each(["stored", "empty"])("does not verify or save A's passkey after B replaces a %s session during the ceremony", async initial => {
  if (initial === "stored") tokenStore.set({ accessToken: access("a"), refreshToken: "r-a" } as never);
  let complete!: (value: object) => void;
  ceremony.authenticate.mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const fetchMock = vi.fn().mockImplementation(async (url: string) => url.endsWith("/options") ? json({ ceremonyId: "ceremony-a", options: {} }) : json({ tokens: { accessToken: access("a"), refreshToken: "r-a" } })); vi.stubGlobal("fetch", fetchMock);
  const pending = beginPasskeySignIn(); await vi.waitFor(() => expect(ceremony.authenticate).toHaveBeenCalledTimes(1));
  const b = access("b");
  if (initial === "empty") { window.localStorage.setItem("nx_access", b); window.localStorage.setItem("nx_refresh", "r-b"); }
  else tokenStore.set({ accessToken: b, refreshToken: "r-b" } as never);
  complete({ id: "fixture-credential" });
  await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" });
  expect(fetchMock).toHaveBeenCalledTimes(1); expect(tokenStore.getAccess()).toBe(b);
});
it("keeps an ordinary completed passkey ceremony", async () => {
  ceremony.authenticate.mockResolvedValue({ id: "fixture-credential" });
  const tokens = { accessToken: access("a"), refreshToken: "r-a" };
  const fetchMock = vi.fn().mockImplementation(async (url: string) => url.endsWith("/options") ? json({ ceremonyId: "ceremony-a", options: {} }) : json({ tokens })); vi.stubGlobal("fetch", fetchMock);
  const result = await beginPasskeySignIn(); expect(result).toMatchObject({ tokens }); expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("a pending second-factor ceremony cannot be resumed or resent as B", async () => {
  tokenStore.set({ accessToken: access("a"), refreshToken: "r-a" } as never); ceremony.authenticate.mockResolvedValue({ id: "fixture" });
  const fetchMock = vi.fn().mockImplementation(async (url: string) => url.endsWith("/options") ? json({ ceremonyId: "a", options: {} }) : json({ pendingToken: "factor-a", method: "TOTP" })); vi.stubGlobal("fetch", fetchMock);
  const factor = await beginPasskeySignIn(); if ("tokens" in factor) throw new Error("Expected factor fixture");
  tokenStore.set({ accessToken: access("b"), refreshToken: "r-b" } as never);
  await expect(verifyPasskeyFactor(factor, "123456")).rejects.toMatchObject({ code: "SESSION_CHANGED" });
  expect(() => resendPasskeyFactor(factor)).toThrow("browser account changed"); expect(fetchMock).toHaveBeenCalledTimes(2);
});
it("a second-factor ceremony still completes after same-user access rotation", async () => {
  tokenStore.set({ accessToken: access("a"), refreshToken: "r-a" } as never); ceremony.authenticate.mockResolvedValue({ id: "fixture" });
  const tokens = { accessToken: access("a"), refreshToken: "r-a-verified" };
  const fetchMock = vi.fn().mockImplementation(async (url: string) => url.endsWith("/options") ? json({ ceremonyId: "a", options: {} }) : url.endsWith("/verify") ? json({ pendingToken: "factor-a", method: "TOTP" }) : json({ tokens })); vi.stubGlobal("fetch", fetchMock);
  const factor = await beginPasskeySignIn(); if ("tokens" in factor) throw new Error("Expected factor fixture");
  tokenStore.set({ accessToken: access("a"), refreshToken: "r-a-rotated" } as never);
  await expect(verifyPasskeyFactor(factor, "123456")).resolves.toEqual(tokens); expect(fetchMock).toHaveBeenCalledTimes(3);
});
it("does not register an A credential under B after a delayed creation ceremony", async () => {
  tokenStore.set({ accessToken: access("a"), refreshToken: "r-a" } as never);
  let complete!: (value: object) => void; ceremony.register.mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const fetchMock = vi.fn().mockResolvedValue(json({ ceremonyId: "registration-a", options: {} })); vi.stubGlobal("fetch", fetchMock);
  const pending = addPasskey("Device", { password: "fixture-password" }); await vi.waitFor(() => expect(ceremony.register).toHaveBeenCalledTimes(1));
  tokenStore.set({ accessToken: access("b"), refreshToken: "r-b" } as never); complete({ id: "fixture" });
  await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" }); expect(fetchMock).toHaveBeenCalledTimes(1);
});
