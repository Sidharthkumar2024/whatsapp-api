import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  api, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession,
  fetchMeFull, getBrowserAccessToken, tokenStore,
} from "./api";

const token = (claims: Record<string, unknown> = {}) => `h.${Buffer.from(JSON.stringify({
  userId: "account-a", tenantId: "tenant-a", role: "BUSINESS_ADMIN", authSessionVersion: 0,
  platformSessionId: "old-session", exp: Math.floor(Date.now() / 1000) + 900, ...claims,
})).toString("base64url")}.s`;
const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status });
const authGate = { acceptSamePrincipalReattachment: true, acceptSessionClear: true, reportTemporaryFailures: true };
const deferred = () => {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>(done => { resolve = done; });
  return { promise, resolve };
};

beforeEach(() => {
  const values = new Map<string, string>(), events = new EventTarget();
  vi.stubGlobal("window", Object.assign(events, {
    location: { origin: "https://whatsapp.nexadly.com" },
    atob: (value: string) => Buffer.from(value, "base64").toString("binary"),
    localStorage: { getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value), removeItem: (key: string) => void values.delete(key) },
    sessionStorage: { setItem: () => undefined, removeItem: () => undefined },
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("explicit auth-gate same-principal session reattachment", () => {
  it("updates its gate snapshot before notification while invalidating old work", async () => {
    tokenStore.setPlatformAccess(token());
    const gate = captureBrowserSession(), oldWork = captureBrowserSession(), next = token({ platformSessionId: "new-session" });
    const observations: boolean[] = [];
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, () => observations.push(browserSessionIsCurrent(gate)));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: next } })));
    await expect(getBrowserAccessToken(true, gate, authGate)).resolves.toBe(next);
    expect(gate.access).toBe(next); expect(browserSessionIsCurrent(gate)).toBe(true);
    expect(browserSessionIsCurrent(oldWork)).toBe(false); expect(observations).toEqual([true]);
  });

  it("recovers the current useAuth me-rejection sequence without returning a signed-out user", async () => {
    const old = token(), next = token({ platformSessionId: "new-session" }); tokenStore.setPlatformAccess(old);
    const gate = captureBrowserSession();
    const fetch = vi.fn().mockImplementation(async (url: string, options: RequestInit) => {
      if (url.endsWith("/platform-session/access")) return json(200, { success: true, data: { accessToken: next } });
      return new Headers(options.headers).get("Authorization") === `Bearer ${next}`
        ? json(200, { success: true, data: { user: { id: "account-a", role: "BUSINESS_ADMIN" } } })
        : json(401, { success: false, error: { code: "UNAUTHORIZED", message: "Browser session has expired." } });
    });
    vi.stubGlobal("fetch", fetch);
    const access = await getBrowserAccessToken(false, gate, authGate);
    expect(await fetchMeFull({ token: access!, session: gate })).toBeNull();
    const renewed = await getBrowserAccessToken(true, gate, authGate);
    expect(renewed).toBe(next);
    expect(await fetchMeFull({ token: renewed!, session: gate })).toMatchObject({ user: { id: "account-a" } });
    expect(tokenStore.getAccess()).toBe(next); expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("shares one renewal between overlapping gates without authorizing an ordinary caller", async () => {
    tokenStore.setPlatformAccess(token()); const firstGate = captureBrowserSession(), secondGate = captureBrowserSession(), ordinary = captureBrowserSession();
    const next = token({ platformSessionId: "new-session" }), pending = deferred(), fetch = vi.fn().mockReturnValue(pending.promise);
    vi.stubGlobal("fetch", fetch);
    const first = getBrowserAccessToken(true, firstGate, authGate), second = getBrowserAccessToken(true, secondGate, authGate);
    const unapproved = getBrowserAccessToken(true, ordinary);
    pending.resolve(json(200, { success: true, data: { accessToken: next } }));
    await expect(Promise.all([first, second, unapproved])).resolves.toEqual([next, next, null]);
    expect(browserSessionIsCurrent(firstGate)).toBe(true); expect(browserSessionIsCurrent(secondGate)).toBe(true);
    expect(browserSessionIsCurrent(ordinary)).toBe(false); expect(fetch).toHaveBeenCalledOnce();
  });

  it("cancels an ordinary old in-flight mutation and never replays it after reattachment", async () => {
    tokenStore.setPlatformAccess(token()); const pending = deferred(), next = token({ platformSessionId: "new-session" });
    const fetch = vi.fn().mockImplementation((url: string) => url.endsWith("/platform-session/access")
      ? Promise.resolve(json(200, { success: true, data: { accessToken: next } })) : pending.promise);
    vi.stubGlobal("fetch", fetch);
    const mutation = api.post("/api/v1/example", { saved: "old state" });
    const rejected = expect(mutation).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    await expect(getBrowserAccessToken(true, captureBrowserSession(), authGate)).resolves.toBe(next);
    pending.resolve(json(200, { success: true, data: { saved: true } })); await rejected;
    expect(fetch).toHaveBeenCalledTimes(2); expect(tokenStore.getAccess()).toBe(next);
  });

  it.each([
    { userId: "account-b" }, { tenantId: "tenant-b" }, { role: "SUPER_ADMIN" }, { authSessionVersion: 1 },
    { actorUserId: "operator", actorRole: "SUPER_ADMIN", actorAuthSessionVersion: 0, supportAccessGrantId: "grant" },
    { supportAccessGrantId: "unexpected" }, { actorAuthSessionVersion: 1 },
    { userId: "" }, { tenantId: "" }, { role: "unknown" }, { authSessionVersion: null }, { platformSessionId: "" },
    { authSessionVersion: undefined }, { platformSessionId: undefined }, { exp: 0 },
    { exp: Math.floor(Date.now() / 1000) + 5 }, { tokenUse: "refresh" },
  ])("never reattaches changed or malformed identity claims %j", async claims => {
    const old = token(); tokenStore.setPlatformAccess(old); const gate = captureBrowserSession();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: token({ platformSessionId: "new-session", ...claims }) } })));
    expect(await getBrowserAccessToken(true, gate, authGate)).toBeNull();
    expect(tokenStore.getAccess()).toBe(old); expect(browserSessionIsCurrent(gate)).toBe(true);
  });

  it("does not reattach an impersonated session even when both actor claims match", async () => {
    const claims = { actorUserId: "operator", actorRole: "SUPER_ADMIN", supportAccessGrantId: "grant" };
    const old = token(claims); tokenStore.setPlatformAccess(old);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: token({ ...claims, platformSessionId: "new-session" }) } })));
    expect(await getBrowserAccessToken(true, captureBrowserSession(), authGate)).toBeNull(); expect(tokenStore.getAccess()).toBe(old);
  });

  it("conservatively leaves tenant-less platform operators on the existing sign-in path", async () => {
    const claims = { role: "SUPER_ADMIN", tenantId: undefined };
    const old = token(claims); tokenStore.setPlatformAccess(old); const gate = captureBrowserSession();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: token({ ...claims, platformSessionId: "new-session" }) } })));
    expect(await getBrowserAccessToken(true, gate, authGate)).toBeNull();
    expect(tokenStore.getAccess()).toBe(old); expect(browserSessionIsCurrent(gate)).toBe(true);
  });

  it.each(["replacement", "logout"])("ignores a late successful renewal after %s", async change => {
    tokenStore.setPlatformAccess(token()); const gate = captureBrowserSession(), pending = deferred();
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(pending.promise));
    const renewal = getBrowserAccessToken(true, gate, authGate);
    const replacement = token({ userId: "account-b", tenantId: "tenant-b", platformSessionId: "b-session" });
    tokenStore.clear(); if (change === "replacement") tokenStore.setPlatformAccess(replacement);
    pending.resolve(json(200, { success: true, data: { accessToken: token({ platformSessionId: "new-session" }) } }));
    expect(await renewal).toBeNull(); expect(tokenStore.getAccess()).toBe(change === "replacement" ? replacement : null);
    expect(browserSessionIsCurrent(gate)).toBe(false);
  });

  it.each([401, 403])("keeps a genuine cookie %s terminal", async status => {
    tokenStore.setPlatformAccess(token()); const gate = captureBrowserSession();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(status, { success: false, error: { code: "TOKEN_REVOKED" } })));
    expect(await getBrowserAccessToken(true, gate, authGate)).toBeNull(); expect(tokenStore.getAccess()).toBeNull();
  });

  it.each(["timeout", "server"])("preserves credentials and reports a temporary %s without reattachment", async mode => {
    const old = token(); tokenStore.setPlatformAccess(old); const gate = captureBrowserSession(), fetch = vi.fn();
    if (mode === "timeout") fetch.mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
    else fetch.mockResolvedValue(json(503, { success: false }));
    vi.stubGlobal("fetch", fetch);
    await expect(getBrowserAccessToken(true, gate, authGate)).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE" });
    expect(tokenStore.getAccess()).toBe(old); expect(browserSessionIsCurrent(gate)).toBe(true); expect(fetch).toHaveBeenCalledOnce();
  });

  it("leaves default access consumers unable to adopt a replacement platform session", async () => {
    const old = token(); tokenStore.setPlatformAccess(old);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: token({ platformSessionId: "new-session" }) } })));
    expect(await getBrowserAccessToken(true)).toBeNull(); expect(tokenStore.getAccess()).toBe(old);
  });

  it("lets an explicit gate join a renewal first started by an ordinary consumer", async () => {
    tokenStore.setPlatformAccess(token()); const gate = captureBrowserSession(), pending = deferred(), next = token({ platformSessionId: "new-session" });
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(pending.promise));
    const ordinary = getBrowserAccessToken(true), approved = getBrowserAccessToken(true, gate, authGate);
    pending.resolve(json(200, { success: true, data: { accessToken: next } }));
    await expect(Promise.all([ordinary, approved])).resolves.toEqual([null, next]);
    expect(browserSessionIsCurrent(gate)).toBe(true);
  });

  it.each(["logout", "replacement"])("does not return reattached access if %s occurs synchronously during notification", async change => {
    tokenStore.setPlatformAccess(token()); const gate = captureBrowserSession(), next = token({ platformSessionId: "new-session" });
    const b = token({ userId: "account-b", tenantId: "tenant-b", platformSessionId: "b-session" });
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, () => {
      if (change === "logout") tokenStore.clear(); else tokenStore.setPlatformAccess(b);
    }, { once: true });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: next } })));
    expect(await getBrowserAccessToken(true, gate, authGate)).toBeNull();
    expect(tokenStore.getAccess()).toBe(change === "logout" ? null : b); expect(browserSessionIsCurrent(gate)).toBe(false);
  });
});
