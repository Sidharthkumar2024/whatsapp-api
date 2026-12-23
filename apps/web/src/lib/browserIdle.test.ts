import { afterEach, describe, expect, it, vi } from "vitest";
import { acceptNewPlatformSignIn, confirmPlatformSignOut, rememberPlatformSignOut, platformBrowserSignOutBlocked, browserIdleExpired, browserIdleKey, localBrowserIdleExpired, readBrowserIdle, WEB_IDLE_TIMEOUT_MS, writeBrowserIdle } from "./browserIdle";
const token = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;
afterEach(() => vi.unstubAllGlobals());
describe("browser inactivity records", () => {
  it("keeps the deadline through access and refresh rotation but separates a new login and account", () => {
    const access = token({ userId: "a", tenantId: "t", role: "BUSINESS_ADMIN", iat: 1 });
    const refresh = token({ ss: 1_000, iat: 1 });
    expect(browserIdleKey(access, refresh)).toBe(browserIdleKey(token({ userId: "a", tenantId: "t", role: "BUSINESS_ADMIN", iat: 2 }), token({ ss: 1_000, iat: 2 })));
    expect(browserIdleKey(access, refresh)).not.toBe(browserIdleKey(access, token({ ss: 2_000, iat: 2 })));
    expect(browserIdleKey(access, refresh)).not.toBe(browserIdleKey(token({ userId: "b", tenantId: "t", role: "BUSINESS_ADMIN" }), refresh));
  });
  it("expires at the exact deadline, fails closed on backward clock movement and preserves explicit expiry", () => {
    const record = { lastActivityAt: 1_000, timeoutMs: WEB_IDLE_TIMEOUT_MS };
    expect(browserIdleExpired(record, 600_999)).toBe(false);
    expect(browserIdleExpired(record, 601_000)).toBe(true);
    expect(browserIdleExpired(record, 999)).toBe(true);
    expect(browserIdleExpired({ ...record, expired: true }, 1_001)).toBe(true);
  });
  it("blocks local refresh on reload after persisted expiry without storing credentials in the record", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) } });
    const access = token({ userId: "a", tenantId: "t", role: "AGENT" }), refresh = token({ ss: 1 });
    const key = browserIdleKey(access, refresh)!;
    writeBrowserIdle(key, { lastActivityAt: Date.now() - 600_000, timeoutMs: WEB_IDLE_TIMEOUT_MS });
    expect(localBrowserIdleExpired(access, refresh)).toBe(true);
    expect([...values.values()].join("")).not.toContain(access);
    expect(readBrowserIdle(key)).toMatchObject({ timeoutMs: 600_000 });
    values.set(key, JSON.stringify({ lastActivityAt: Date.now(), timeoutMs: 86_400_000 }));
    expect(readBrowserIdle(key)).toBeNull();
  });
  it("keeps failed platform signout blocked through token clear/reload until a different explicit login", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
    const old = token({ userId: "a", platformSessionId: "old-browser-session" });
    const replacement = token({ userId: "b", platformSessionId: "replacement-browser-session" });
    rememberPlatformSignOut(old);
    expect(platformBrowserSignOutBlocked(old)).toBe(true);
    expect(platformBrowserSignOutBlocked(null)).toBe(true);
    acceptNewPlatformSignIn(old); expect(platformBrowserSignOutBlocked(null)).toBe(true);
    expect(platformBrowserSignOutBlocked(replacement)).toBe(false);
    acceptNewPlatformSignIn(replacement); expect(platformBrowserSignOutBlocked(null)).toBe(false);
    expect([...values.values()].join("")).not.toContain(old);
  });
  it("rejects an old live cookie on sibling login and adopts a verified different login on the original portal", async () => {
    const portalStorage = new Map<string, string>(); let storage = portalStorage; let cookie = "";
    const location = { origin: "https://whatsapp.nexadly.com" };
    vi.stubGlobal("window", { location, localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) }, atob: (value: string) => Buffer.from(value, "base64").toString("binary"), dispatchEvent: () => true });
    vi.stubGlobal("document", { get cookie() { return cookie; }, set cookie(value: string) { cookie = value.includes("Max-Age=0") ? "" : value.split(";")[0]; } });
    const { getBrowserAccessToken, saveSignInTokens, tokenStore } = await import("./api");
    const claims = { tenantId: "t", role: "BUSINESS_ADMIN", exp: Math.floor(Date.now() / 1000) + 900 };
    const old = token({ ...claims, userId: "a", platformSessionId: "old-browser-session" });
    const next = token({ ...claims, userId: "b", platformSessionId: "new-browser-session" });
    rememberPlatformSignOut(old); tokenStore.clear();
    location.origin = "https://login.nexadly.com"; storage = new Map();
    let serverToken = old;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: true, data: { accessToken: serverToken } }), { status: 200, headers: { "Content-Type": "application/json" } })));
    await expect(getBrowserAccessToken()).resolves.toBeNull(); expect(tokenStore.getAccess()).toBeNull();
    serverToken = next;
    await saveSignInTokens({ accessToken: next, refreshToken: "explicit-new-login-refresh" } as never);
    expect(tokenStore.getAccess()).toBe(next); expect(cookie).toBe("");
    location.origin = "https://whatsapp.nexadly.com"; storage = portalStorage;
    expect(portalStorage.get("nx_idle:platform-sign-out")).toBe("old-browser-session");
    await expect(getBrowserAccessToken()).resolves.toBe(next);
    expect(tokenStore.getAccess()).toBe(next); expect(portalStorage.has("nx_idle:platform-sign-out")).toBe(false);
  });
  it("preserves newer and concurrent sibling signout markers against delayed cookie lookup and old confirmation", async () => {
    const storage = new Map<string, string>(), cookies = new Map<string, string>();
    vi.stubGlobal("window", { location: { origin: "https://login.nexadly.com" }, localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) }, atob: (value: string) => Buffer.from(value, "base64").toString("binary"), dispatchEvent: () => true });
    vi.stubGlobal("document", { get cookie() { return [...cookies].map(([key, value]) => `${key}=${value}`).join("; "); }, set cookie(value: string) { const [pair] = value.split(";"); const [name, item] = pair.split("="); if (value.includes("Max-Age=0")) cookies.delete(name); else cookies.set(name, item); } });
    const { getBrowserAccessToken, saveSignInTokens, tokenStore } = await import("./api");
    const claims = { tenantId: "t", role: "BUSINESS_ADMIN", exp: Math.floor(Date.now() / 1000) + 900 };
    const a = token({ ...claims, userId: "a", platformSessionId: "session-a" });
    const b = token({ ...claims, userId: "b", platformSessionId: "session-b" });
    const c = token({ ...claims, userId: "c", platformSessionId: "session-c" });
    tokenStore.clear(); rememberPlatformSignOut(a);
    let release!: (response: Response) => void; let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    vi.stubGlobal("fetch", vi.fn(() => { entered(); return new Promise<Response>(resolve => { release = resolve; }); }));
    const pending = getBrowserAccessToken(); await started; rememberPlatformSignOut(c);
    release(new Response(JSON.stringify({ success: true, data: { accessToken: b } }), { status: 200, headers: { "Content-Type": "application/json" } }));
    await expect(pending).resolves.toBeNull(); expect(tokenStore.getAccess()).toBeNull(); expect(platformBrowserSignOutBlocked(c)).toBe(true);
    // An old A tab's later successful/no-op logout cannot clear C's failure.
    confirmPlatformSignOut(a); expect(platformBrowserSignOutBlocked(c)).toBe(true); expect(cookies.has("nx_idle_sign_out_session-c")).toBe(true);
    let enteredLogin!: () => void; const loginStarted = new Promise<void>(resolve => { enteredLogin = resolve; });
    vi.stubGlobal("fetch", vi.fn(() => { enteredLogin(); return new Promise<Response>(resolve => { release = resolve; }); }));
    const signingIn = saveSignInTokens({ accessToken: b, refreshToken: "explicit-login" } as never);
    await loginStarted; rememberPlatformSignOut(a);
    release(new Response(JSON.stringify({ success: true, data: { accessToken: b } }), { status: 200, headers: { "Content-Type": "application/json" } }));
    await expect(signingIn).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(tokenStore.getAccess()).toBeNull(); expect(platformBrowserSignOutBlocked(c)).toBe(true);
  });
  it("storage denial remains safe for callers with an in-memory lease", () => {
    vi.stubGlobal("window", { localStorage: { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } } });
    expect(readBrowserIdle("key")).toBeNull(); expect(() => writeBrowserIdle("key", { lastActivityAt: 1, timeoutMs: 600_000 })).not.toThrow();
  });
});
