import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, captureBrowserSession, fetchMe, fetchMeFull, getBrowserAccessToken, refreshLocalAccessToken, tokenStore } from "./api";

let storage: Map<string, string>;
const jwt = (user = "a", seconds = 900, platformSessionId?: string) => `h.${Buffer.from(JSON.stringify({ userId: user, tenantId: user, role: "BUSINESS_ADMIN", exp: Math.floor(Date.now() / 1000) + seconds, platformSessionId })).toString("base64url")}.s`;
const json = (status: number, data: unknown, extra: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...extra } });
beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("window", { location: { origin: "http://127.0.0.1:3032" }, atob: (text: string) => Buffer.from(text, "base64").toString("binary"), dispatchEvent: () => true,
    localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value), removeItem: (key: string) => void storage.delete(key) },
    sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined } });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("recoverable session checks", () => {
  it("preserves tokens and a saved draft when a non-JSON429 includes Retry-After", async () => {
    const access = jwt(); tokenStore.set({ accessToken: access, refreshToken: "r-a" } as never); storage.set("nx_autosave:services:a", "unsent draft");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Temporarily busy", { status: 429, headers: { "Retry-After": "17" } })));
    await expect(fetchMeFull()).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE", status: 429, retryAfterSeconds: 17 });
    expect(tokenStore.getAccess()).toBe(access); expect(tokenStore.getRefresh()).toBe("r-a"); expect(storage.get("nx_autosave:services:a")).toBe("unsent draft");
  });
  it.each(["network", "503", "unreadable", "missing-user"])("keeps credentials on a %s failure instead of returning signed out", async mode => {
    const access = jwt(); tokenStore.set({ accessToken: access, refreshToken: "r-a" } as never);
    const fetch = vi.fn();
    if (mode === "network") fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    else if (mode === "503") fetch.mockResolvedValue(new Response("Unavailable", { status: 503 }));
    else if (mode === "unreadable") fetch.mockResolvedValue(new Response("{broken", { status: 200 }));
    else fetch.mockResolvedValue(json(200, { success: true, data: {} }));
    vi.stubGlobal("fetch", fetch);
    await expect(fetchMeFull()).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE" });
    expect(tokenStore.getAccess()).toBe(access); expect(tokenStore.getRefresh()).toBe("r-a");
  });
  it.each([401, 403])("retains the confirmed%s rejection contract", async status => {
    tokenStore.set({ accessToken: jwt(), refreshToken: "r-a" } as never);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(status, { success: false, error: { code: "TOKEN_REVOKED" } })));
    await expect(fetchMeFull()).resolves.toBeNull();
  });
  it("does not convert a passkey completion's temporary failure into a null user", async () => {
    const access = jwt(); tokenStore.set({ accessToken: access, refreshToken: "r-a" } as never);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(429, { success: false }, { "Retry-After": "3" })));
    await expect(fetchMe()).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE", retryAfterSeconds: 3 }); expect(tokenStore.getAccess()).toBe(access);
  });
  it("retains Google's installed credentials when the identity check is temporarily unavailable", async () => {
    const { completeGoogleSession } = await import("./googleLogin");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(503, { success: false })));
    const access = jwt();
    await expect(completeGoogleSession({ accessToken: access, refreshToken: "r-a" } as never, { billing: false, plan: null })).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE" });
    expect(tokenStore.getAccess()).toBe(access); expect(tokenStore.getRefresh()).toBe("r-a");
  });
  it("rejects late accountA results without clearing or accepting accountB", async () => {
    tokenStore.set({ accessToken: jwt(), refreshToken: "r-a" } as never);
    let finish!: (response: Response) => void;
    const fetch = vi.fn().mockReturnValue(new Promise<Response>(resolve => { finish = resolve; })); vi.stubGlobal("fetch", fetch);
    const pending = fetchMeFull(); await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const b = jwt("b"); tokenStore.set({ accessToken: b, refreshToken: "r-b" } as never);
    finish(json(429, { success: false }));
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" }); expect(tokenStore.getAccess()).toBe(b); expect(tokenStore.getRefresh()).toBe("r-b");
  });
  it("supports an HTTP-date Retry-After without an automatic retry", async () => {
    tokenStore.set({ accessToken: jwt(), refreshToken: "r-a" } as never);
    const fetch = vi.fn().mockResolvedValue(json(429, { success: false }, { "Retry-After": new Date(Date.now() + 20_000).toUTCString() })); vi.stubGlobal("fetch", fetch);
    await expect(fetchMeFull()).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE", retryAfterSeconds: expect.any(Number) }); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("bounds an extreme Retry-After so the recovery deadline stays finite", async () => {
    tokenStore.set({ accessToken: jwt(), refreshToken: "r-a" } as never);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("busy", { status: 429, headers: { "Retry-After": "1e308" } })));
    await expect(fetchMeFull()).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE", retryAfterSeconds: 86400 });
  });
});

describe("renewal keeps temporary errors distinct from revocation", () => {
  it.each(["platform", "local"])("the %s gate reports429 but retains its original credentials", async origin => {
    const access = jwt("a", 1, origin === "platform" ? "platform-a" : undefined);
    if (origin === "platform") { Object.assign(window.location, { origin: "https://whatsapp.nexadly.com" }); tokenStore.setPlatformAccess(access); }
    else tokenStore.set({ accessToken: access, refreshToken: "r-a" } as never);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(429, { success: false }, { "Retry-After": "11" })));
    await expect(getBrowserAccessToken(true, captureBrowserSession(), { acceptSessionClear: true, reportTemporaryFailures: true })).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE", retryAfterSeconds: 11 });
    expect(tokenStore.getAccess()).toBe(access); expect(tokenStore.getRefresh()).toBe(origin === "platform" ? null : "r-a");
  });
  it.each([401, 403])("still clears an exactly matching platform session after confirmed%s", async status => {
    Object.assign(window.location, { origin: "https://whatsapp.nexadly.com" }); tokenStore.setPlatformAccess(jwt("a", 1, "platform-a"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(status, { success: false, error: { code: "TOKEN_REVOKED" } })));
    await expect(getBrowserAccessToken(true, captureBrowserSession(), { acceptSessionClear: true, reportTemporaryFailures: true })).resolves.toBeNull(); expect(tokenStore.getAccess()).toBeNull();
  });
  it("does not introduce rejected promises for ordinary platform access consumers on a network failure", async () => {
    Object.assign(window.location, { origin: "https://whatsapp.nexadly.com" }); const access = jwt("a", 1, "platform-a"); tokenStore.setPlatformAccess(access);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Offline")));
    await expect(getBrowserAccessToken(true)).resolves.toBe(access); expect(tokenStore.getAccess()).toBe(access);
  });
  it("shares a local renewal while a strict gate preserves its temporary error", async () => {
    const access = jwt("a", 1); tokenStore.set({ accessToken: access, refreshToken: "r-a" } as never);
    let finish!: (response: Response) => void;
    const fetch = vi.fn().mockReturnValue(new Promise<Response>(resolve => { finish = resolve; })); vi.stubGlobal("fetch", fetch);
    const ordinary = refreshLocalAccessToken(); const gate = refreshLocalAccessToken({ reportTemporaryFailures: true });
    const rejected = expect(gate).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE" });
    finish(json(503, { success: false })); await expect(ordinary).resolves.toBeNull(); await rejected;
    expect(fetch).toHaveBeenCalledTimes(1); expect(tokenStore.getAccess()).toBe(access);
  });
  it("keeps generic non-JSON429 API errors typed for callers", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("busy", { status: 429, headers: { "Retry-After": "9" } })));
    await expect(api.get("/api/v1/example", { auth: false })).rejects.toMatchObject({ status: 429, retryAfterSeconds: 9 });
  });
});
