import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, getBrowserAccessToken, refreshLocalAccessToken, tokenStore, logout, exitImpersonation, uploadInboxMedia, login, captureBrowserSession, saveSignInTokens, startImpersonation, startCustomerPinSupportAccess } from "./api";

function jwt(expInSeconds: number, extra: Record<string, unknown> = {}): string {
  const payload = Buffer.from(JSON.stringify({ userId: "u1", exp: Math.floor(Date.now() / 1000) + expInSeconds, ...extra })).toString("base64url");
  return `h.${payload}.s`;
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

let storage: Map<string, string>;
let sessionStorage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  sessionStorage = new Map();
  vi.stubGlobal("window", {
    location: { origin: "https://portal.example-partner.com" },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    },
    crypto: webcrypto,
    sessionStorage: { getItem: (k: string) => sessionStorage.get(k) ?? null, setItem: (k: string, v: string) => void sessionStorage.set(k, v), removeItem: (k: string) => void sessionStorage.delete(k) },
    atob: (s: string) => Buffer.from(s, "base64").toString("binary"),
    dispatchEvent: () => true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("access token renewal on white-label and local origins", () => {
  it("renews a token that is about to expire before sending the request", async () => {
    tokenStore.set({ accessToken: jwt(5), refreshToken: "r1" } as never);
    const fresh = jwt(900);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(200, { success: true, data: { accessToken: fresh, refreshToken: "r2" } }))
      .mockResolvedValueOnce(json(200, { success: true, data: { ok: true } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(api.get("/api/v1/thing")).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/v1\/auth\/refresh$/);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ refreshToken: "r1" });
    expect(new Headers(fetchMock.mock.calls[1][1].headers).get("Authorization")).toBe(`Bearer ${fresh}`);
    expect(tokenStore.getRefresh()).toBe("r2");
  });

  it("retries once after a TOKEN_EXPIRED answer, and not again", async () => {
    tokenStore.set({ accessToken: jwt(600), refreshToken: "r1" } as never);
    const expired = json(401, { success: false, error: { code: "TOKEN_EXPIRED", message: "Access token has expired." } });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(json(200, { success: true, data: { accessToken: jwt(900), refreshToken: "r2" } }))
      .mockResolvedValueOnce(json(401, { success: false, error: { code: "TOKEN_EXPIRED", message: "still" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(api.get("/api/v1/thing")).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("shares one refresh between concurrent callers", async () => {
    tokenStore.set({ accessToken: jwt(1), refreshToken: "r1" } as never);
    const fetchMock = vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: jwt(900), refreshToken: "r2" } }));
    vi.stubGlobal("fetch", fetchMock);
    const [a, b] = await Promise.all([getBrowserAccessToken(), getBrowserAccessToken()]);
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses tokens another tab already rotated when this refresh is rejected", async () => {
    tokenStore.set({ accessToken: jwt(1), refreshToken: "r1" } as never);
    const otherTabAccess = jwt(900);
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => {
      tokenStore.set({ accessToken: otherTabAccess, refreshToken: "r-other" } as never);
      return json(401, { success: false, error: { code: "TOKEN_REVOKED", message: "revoked" } });
    }));
    await expect(refreshLocalAccessToken()).resolves.toBe(otherTabAccess);
  });

  it("leaves tokens without a refresh token alone", async () => {
    storage.set("nx_access", jwt(1));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(getBrowserAccessToken()).resolves.toBe(storage.get("nx_access"));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("local refresh coordination between browser tabs", () => {
  function pendingLock() {
    let enter!: () => Promise<string | null>;
    let finish!: (token: string | null) => void;
    const request = vi.fn((_name: string, _options: LockOptions, callback: () => Promise<string | null>) => {
      enter = callback;
      return new Promise<string | null>(resolve => { finish = resolve; });
    });
    vi.stubGlobal("navigator", { locks: { request } });
    return { request, enter: () => enter(), finish: (token: string | null) => finish(token) };
  }

  it("reuses the same account's rotated pair after waiting for another tab", async () => {
    tokenStore.set({ accessToken: jwt(1), refreshToken: "r1" } as never);
    const lock = pendingLock(), fetchMock = vi.fn().mockResolvedValue(json(401, { success: false, error: { code: "TOKEN_REVOKED" } })); vi.stubGlobal("fetch", fetchMock);
    const renewal = getBrowserAccessToken();
    await vi.waitFor(() => expect(lock.request).toHaveBeenCalledTimes(1));
    const fresh = jwt(900); tokenStore.set({ accessToken: fresh, refreshToken: "r2" } as never);
    lock.finish(await lock.enter());
    await expect(renewal).resolves.toBe(fresh); expect(fetchMock).not.toHaveBeenCalled(); expect(tokenStore.getRefresh()).toBe("r2");
  });

  it("does not start a queued renewal after logout or account replacement", async () => {
    tokenStore.set({ accessToken: jwt(1), refreshToken: "r1" } as never);
    const lock = pendingLock(), fetchMock = vi.fn().mockResolvedValue(json(401, { success: false, error: { code: "TOKEN_REVOKED" } })); vi.stubGlobal("fetch", fetchMock);
    const renewal = refreshLocalAccessToken();
    await vi.waitFor(() => expect(lock.request).toHaveBeenCalledTimes(1));
    tokenStore.clear(); const replacement = jwt(900, { userId: "replacement" }); tokenStore.set({ accessToken: replacement, refreshToken: "r-other" } as never);
    lock.finish(await lock.enter());
    await expect(renewal).resolves.toBeNull(); expect(fetchMock).not.toHaveBeenCalled(); expect(tokenStore.getAccess()).toBe(replacement); expect(tokenStore.getRefresh()).toBe("r-other");
  });

  it("preserves credentials and reports a temporary check failure if the lock wait expires", async () => {
    const access = jwt(1); tokenStore.set({ accessToken: access, refreshToken: "r1" } as never);
    vi.stubGlobal("navigator", { locks: { request: vi.fn().mockRejectedValue(new DOMException("Fixture timeout", "TimeoutError")) } });
    const fetchMock = vi.fn().mockResolvedValue(json(401, { success: false, error: { code: "TOKEN_REVOKED" } })); vi.stubGlobal("fetch", fetchMock);
    await expect(getBrowserAccessToken(true, captureBrowserSession(), { reportTemporaryFailures: true })).rejects.toMatchObject({ code: "AUTH_UNAVAILABLE" });
    expect(fetchMock).not.toHaveBeenCalled(); expect(tokenStore.getAccess()).toBe(access); expect(tokenStore.getRefresh()).toBe("r1");
  });
});

function deferredResponse() {
  let resolve!: (response: Response) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<Response>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const platform = () => { Object.assign(window.location, { origin: "https://whatsapp.nexadly.com" }); };
const platformJwt = (userId: string) => jwt(900, { userId, tenantId: userId, role: "BUSINESS_ADMIN", platformSessionId: userId });

describe("session changes while access renewal is pending", () => {
  it("keeps initial platform-cookie bootstrap and concurrent access reads", async () => {
    platform();
    const delayed = deferredResponse(), access = platformJwt("a");
    const fetchMock = vi.fn().mockReturnValue(delayed.promise); vi.stubGlobal("fetch", fetchMock);
    const first = getBrowserAccessToken(), second = getBrowserAccessToken();
    delayed.resolve(json(200, { success: true, data: { accessToken: access } }));
    await expect(Promise.all([first, second])).resolves.toEqual([access, access]);
    expect(tokenStore.getAccess()).toBe(access); expect(tokenStore.getRefresh()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["success", "failure"])("does not overwrite or clear a replacement account after late platform %s", async outcome => {
    platform(); tokenStore.setPlatformAccess(platformJwt("a"));
    const delayed = deferredResponse(); vi.stubGlobal("fetch", vi.fn().mockReturnValue(delayed.promise));
    const pending = getBrowserAccessToken(true);
    tokenStore.clear(); const replacement = platformJwt("b"); tokenStore.setPlatformAccess(replacement);
    if (outcome === "success") delayed.resolve(json(200, { success: true, data: { accessToken: platformJwt("a") } }));
    else delayed.reject(new Error("fixture network failure"));
    const result = await pending;
    expect(tokenStore.getAccess()).toBe(replacement); expect(result).toBeNull();
  });

  it("does not resurrect platform access after logout even when the old request began without local tokens", async () => {
    platform(); const delayed = deferredResponse(); vi.stubGlobal("fetch", vi.fn().mockReturnValue(delayed.promise));
    const pending = getBrowserAccessToken(); tokenStore.clear();
    delayed.resolve(json(200, { success: true, data: { accessToken: platformJwt("a") } }));
    expect(await pending).toBeNull(); expect(tokenStore.getAccess()).toBeNull();
  });

  it("does not fall back to a captured local token after logout", async () => {
    tokenStore.set({ accessToken: jwt(1), refreshToken: "r-a" } as never);
    const delayed = deferredResponse(); vi.stubGlobal("fetch", vi.fn().mockReturnValue(delayed.promise));
    const pending = getBrowserAccessToken(); tokenStore.clear();
    delayed.resolve(json(401, { success: false, error: { code: "TOKEN_REVOKED" } }));
    expect(await pending).toBeNull(); expect(tokenStore.getAccess()).toBeNull();
  });

  it("does not overwrite a newly entered support session whose refresh slot is unchanged", async () => {
    tokenStore.set({ accessToken: jwt(1), refreshToken: "r-admin" } as never);
    const delayed = deferredResponse(); vi.stubGlobal("fetch", vi.fn().mockReturnValue(delayed.promise));
    const pending = refreshLocalAccessToken();
    const support = jwt(900, { userId: "customer", actorUserId: "u1", tenantId: "customer" });
    tokenStore.stashOperatorAndSetImpersonation(support);
    delayed.resolve(json(200, { success: true, data: { accessToken: jwt(900), refreshToken: "r-admin-new" } }));
    expect(await pending).toBeNull(); expect(tokenStore.getAccess()).toBe(support);
    expect(tokenStore.restoreOperatorFromStash()).toBe(true); expect(tokenStore.getRefresh()).toBe("r-admin");
  });

  it("does not share the prior account's local refresh promise with a new account", async () => {
    const a = deferredResponse(), b = deferredResponse();
    tokenStore.set({ accessToken: jwt(1), refreshToken: "r-a" } as never);
    const fetchMock = vi.fn().mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise); vi.stubGlobal("fetch", fetchMock);
    const first = getBrowserAccessToken();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    tokenStore.clear(); tokenStore.set({ accessToken: jwt(1, { userId: "b" }), refreshToken: "r-b" } as never);
    const second = getBrowserAccessToken();
    a.resolve(json(200, { success: true, data: { accessToken: jwt(900), refreshToken: "r-a-new" } }));
    const freshB = jwt(900, { userId: "b" }); b.resolve(json(200, { success: true, data: { accessToken: freshB, refreshToken: "r-b-new" } }));
    const results = await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(2); expect(results).toEqual([null, freshB]); expect(tokenStore.getRefresh()).toBe("r-b-new");
  });

  it("does not replay an old account's action with a new account after a late401", async () => {
    tokenStore.set({ accessToken: jwt(600), refreshToken: "r-a" } as never);
    const delayed = deferredResponse();
    const fetchMock = vi.fn().mockReturnValueOnce(delayed.promise)
      .mockResolvedValueOnce(json(200, { success: true, data: { accessToken: jwt(900, { userId: "b" }), refreshToken: "r-b-new" } }))
      .mockResolvedValueOnce(json(200, { success: true, data: { saved: true } }));
    vi.stubGlobal("fetch", fetchMock);
    const pending = api.post("/api/v1/thing", { action: "from-a" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    tokenStore.clear(); tokenStore.set({ accessToken: jwt(600, { userId: "b" }), refreshToken: "r-b" } as never);
    delayed.resolve(json(401, { success: false, error: { code: "TOKEN_EXPIRED" } }));
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("direct async session consumers", () => {
  it("rejects a late successful response from A after B replaces the browser session", async () => {
    tokenStore.set({ accessToken: jwt(600), refreshToken: "r-a" } as never);
    const delayed = deferredResponse(), fetchMock = vi.fn().mockReturnValue(delayed.promise); vi.stubGlobal("fetch", fetchMock);
    const pending = api.get("/api/v1/private-a");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const replacement = jwt(600, { userId: "b" }); tokenStore.set({ accessToken: replacement, refreshToken: "r-b" } as never);
    delayed.resolve(json(200, { success: true, data: { privateAccount: "a" } }));
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" }); expect(tokenStore.getAccess()).toBe(replacement);
  });

  it("keeps B's platform renewal in flight when A's older request finishes", async () => {
    platform(); tokenStore.setPlatformAccess(platformJwt("a"));
    const a = deferredResponse(), b = deferredResponse();
    const fetchMock = vi.fn().mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise); vi.stubGlobal("fetch", fetchMock);
    const first = getBrowserAccessToken(true);
    tokenStore.setPlatformAccess(platformJwt("b")); const second = getBrowserAccessToken(true);
    a.resolve(json(200, { success: true, data: { accessToken: platformJwt("a") } })); await expect(first).resolves.toBeNull();
    const third = getBrowserAccessToken(true); const count = fetchMock.mock.calls.length;
    const fresh = platformJwt("b"); b.resolve(json(200, { success: true, data: { accessToken: fresh } }));
    await expect(Promise.all([second, third])).resolves.toEqual([fresh, fresh]); expect(count).toBe(2);
  });

  it("does not replay a contacts mutation as B after A's late401", async () => {
    const { contactsRequest } = await import("../../app/contacts/contactRequests");
    tokenStore.set({ accessToken: jwt(600), refreshToken: "r-a" } as never);
    const delayed = deferredResponse(), fetchMock = vi.fn().mockReturnValue(delayed.promise); vi.stubGlobal("fetch", fetchMock);
    const pending = contactsRequest("/api/v1/contacts/import", { method: "POST", body: "fixture" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const replacement = jwt(600, { userId: "b" }); tokenStore.set({ accessToken: replacement, refreshToken: "r-b" } as never);
    delayed.resolve(json(401, { success: false, error: { code: "TOKEN_EXPIRED" } }));
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" }); expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(tokenStore.getAccess()).toBe(replacement);
  });

  it("late Google completion failure cannot clear B's replacement tokens", async () => {
    const { completeGoogleSession } = await import("./googleLogin");
    const delayed = deferredResponse(), fetchMock = vi.fn().mockReturnValue(delayed.promise); vi.stubGlobal("fetch", fetchMock);
    const pending = completeGoogleSession({ accessToken: jwt(600), refreshToken: "r-a" } as never, null as never);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const replacement = jwt(600, { userId: "b" }); tokenStore.set({ accessToken: replacement, refreshToken: "r-b" } as never);
    delayed.resolve(json(401, { success: false, error: { code: "TOKEN_REVOKED" } }));
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" }); expect(tokenStore.getAccess()).toBe(replacement);
  });

  it("a delayed logout revokes captured A without clearing B", async () => {
    tokenStore.set({ accessToken: jwt(600), refreshToken: "r-a" } as never);
    const delayed = deferredResponse(), fetchMock = vi.fn().mockReturnValue(delayed.promise); vi.stubGlobal("fetch", fetchMock);
    const pending = logout();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ refreshToken: "r-a" });
    const replacement = jwt(600, { userId: "b" }); tokenStore.set({ accessToken: replacement, refreshToken: "r-b" } as never);
    delayed.resolve(json(200, { success: true, data: { loggedOut: true } }));
    await pending; expect(tokenStore.getAccess()).toBe(replacement); expect(tokenStore.getRefresh()).toBe("r-b");
  });

  it("late operator exit cannot restore A over a new account", async () => {
    tokenStore.set({ accessToken: jwt(600), refreshToken: "r-admin" } as never);
    tokenStore.stashOperatorAndSetImpersonation(jwt(600, { userId: "customer", actorUserId: "u1" }));
    const delayed = deferredResponse(), fetchMock = vi.fn().mockReturnValue(delayed.promise); vi.stubGlobal("fetch", fetchMock);
    const pending = exitImpersonation(); await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    tokenStore.clear(); const replacement = jwt(600, { userId: "b" }); tokenStore.set({ accessToken: replacement, refreshToken: "r-b" } as never);
    delayed.resolve(json(200, { success: true, data: { exited: true } }));
    await pending; expect(tokenStore.getAccess()).toBe(replacement); expect(tokenStore.restoreOperatorFromStash()).toBe(false);
  });

  it("normal operator exit still restores its exact parked token pair", async () => {
    const admin = jwt(600); tokenStore.set({ accessToken: admin, refreshToken: "r-admin" } as never);
    tokenStore.stashOperatorAndSetImpersonation(jwt(600, { userId: "customer", actorUserId: "u1" }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { exited: true } })));
    await exitImpersonation(); expect(tokenStore.getAccess()).toBe(admin); expect(tokenStore.getRefresh()).toBe("r-admin");
  });
});

describe("renewed identities and raw uploads", () => {
  it.each(["principal", "platform session"])("does not install a platform access response for a different %s", async mismatch => {
    platform(); const current = platformJwt("b"); tokenStore.setPlatformAccess(current);
    const wrong = mismatch === "principal" ? platformJwt("a") : jwt(900, { userId: "b", tenantId: "b", role: "BUSINESS_ADMIN", platformSessionId: "other-session" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: wrong } })));
    expect(await getBrowserAccessToken(true)).toBeNull(); expect(tokenStore.getAccess()).toBe(current);
  });

  it("keeps a fresh platform support bearer until explicit exit", async () => {
    platform(); tokenStore.setPlatformAccess(platformJwt("admin"));
    const support = jwt(600, { userId: "customer", tenantId: "customer", role: "BUSINESS_ADMIN", actorUserId: "admin" });
    tokenStore.stashOperatorAndSetImpersonation(support);
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    expect(await getBrowserAccessToken()).toBe(support); expect(fetchMock).not.toHaveBeenCalled();
    expect(tokenStore.restoreOperatorFromStash()).toBe(true); expect(tokenStore.getAccess()).toBe(platformJwt("admin"));
  });

  it("an expired support bearer can restore only its parked operator without replaying the old request", async () => {
    platform(); const operator = platformJwt("admin"); tokenStore.setPlatformAccess(operator);
    tokenStore.stashOperatorAndSetImpersonation(jwt(-1, { userId: "customer", actorUserId: "admin" }));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: operator } })));
    expect(await getBrowserAccessToken()).toBeNull(); expect(tokenStore.getAccess()).toBe(operator);
  });

  it("does not return a raw A media upload result into replacement B", async () => {
    tokenStore.set({ accessToken: jwt(600), refreshToken: "r-a" } as never);
    const delayed = deferredResponse(), fetchMock = vi.fn().mockReturnValue(delayed.promise); vi.stubGlobal("fetch", fetchMock);
    const pending = uploadInboxMedia(new File(["fixture"], "sample.png", { type: "image/png" }), "image");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const replacement = jwt(600, { userId: "b" }); tokenStore.set({ accessToken: replacement, refreshToken: "r-b" } as never);
    delayed.resolve(json(200, { success: true, data: { url: "/api/v1/media/file/a", mimeType: "image/png" } }));
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" }); expect(tokenStore.getAccess()).toBe(replacement);
  });
});

it("a local refresh never installs a different principal from the response", async () => {
  const current = jwt(600, { userId: "b" }); tokenStore.set({ accessToken: current, refreshToken: "r-b" } as never);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { accessToken: jwt(900), refreshToken: "r-a" } })));
  expect(await refreshLocalAccessToken()).toBeNull(); expect(tokenStore.getAccess()).toBe(current); expect(tokenStore.getRefresh()).toBe("r-b");
});
it("normal logout revokes a refresh-only stored session", async () => {
  storage.set("nx_refresh", "refresh-only-a");
  const fetchMock = vi.fn().mockResolvedValue(json(200, { success: true, data: { loggedOut: true } })); vi.stubGlobal("fetch", fetchMock);
  await logout(); expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ refreshToken: "refresh-only-a" });
  expect(tokenStore.getRefresh()).toBeNull(); expect(tokenStore.getAccess()).toBeNull();
});

it.each(["local", "platform"])("direct %s account replacement removes stale operator tokens", async mode => {
  tokenStore.set({ accessToken: jwt(600), refreshToken: "r-admin-a" } as never);
  tokenStore.stashOperatorAndSetImpersonation(jwt(600, { userId: "customer", actorUserId: "u1" }));
  const b = jwt(600, { userId: "b" });
  if (mode === "local") tokenStore.set({ accessToken: b, refreshToken: "r-b" } as never); else tokenStore.setPlatformAccess(b);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(403, { success: false, error: { code: "FORBIDDEN" } })));
  await exitImpersonation(); expect(tokenStore.getAccess()).toBe(b); expect(tokenStore.restoreOperatorFromStash()).toBe(false);
});

describe("cross-tab storage writes before the storage event is delivered", () => {
  const otherTabB = () => { const b = jwt(600, { userId: "b" }); storage.set("nx_access", b); storage.set("nx_refresh", "r-b"); return b; };
  it("does not save a delayed public login over B from an initially empty snapshot", async () => {
    const delayed = deferredResponse(), fetchMock = vi.fn().mockReturnValue(delayed.promise); vi.stubGlobal("fetch", fetchMock);
    const pending = login("a@example.test", "fixture-password"); await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const b = otherTabB(); delayed.resolve(json(200, { success: true, data: { accessToken: jwt(900), refreshToken: "r-a", user: { id: "u1" } } }));
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" }); expect(tokenStore.getAccess()).toBe(b); expect(tokenStore.getRefresh()).toBe("r-b");
  });
  it("does not turn an old empty-snapshot command into B's command after cookie access returns", async () => {
    platform(); const delayed = deferredResponse();
    const fetchMock = vi.fn().mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(json(200, { success: true, data: { saved: true } })); vi.stubGlobal("fetch", fetchMock);
    const pending = api.post("/api/v1/thing", { oldDraft: "a" }); await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const b = otherTabB(); delayed.resolve(json(200, { success: true, data: { accessToken: platformJwt("a") } }));
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" }); expect(fetchMock).toHaveBeenCalledTimes(1); expect(tokenStore.getAccess()).toBe(b);
  });
  it("permits an initial authenticated command through its own cookie bootstrap", async () => {
    platform(); const a = platformJwt("a");
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, { success: true, data: { accessToken: a } })).mockResolvedValueOnce(json(200, { success: true, data: { ok: true } })); vi.stubGlobal("fetch", fetchMock);
    await expect(api.get("/api/v1/thing")).resolves.toEqual({ ok: true }); expect(new Headers(fetchMock.mock.calls[1][1].headers).get("Authorization")).toBe("Bearer " + a);
  });
  it("permits an initial raw upload through its own cookie bootstrap", async () => {
    platform(); const a = platformJwt("a");
    const fetchMock = vi.fn().mockResolvedValueOnce(json(200, { success: true, data: { accessToken: a } })).mockResolvedValueOnce(json(200, { success: true, data: { url: "https://media.example.test/a", mimeType: "image/png" } })); vi.stubGlobal("fetch", fetchMock);
    await expect(uploadInboxMedia(new File(["fixture"], "a.png", { type: "image/png" }), "image")).resolves.toEqual({ url: "https://media.example.test/a", mimeType: "image/png" });
  });
});


describe("originating context survives helper continuations", () => {
  const rawB = () => { const b = jwt(600, { userId: "b" }); storage.set("nx_access", b); storage.set("nx_refresh", "r-b"); return b; };
  it.each(["empty", "refresh-only"])("password helper retains its %s invocation through the API continuation", async mode => {
    if (mode === "refresh-only") storage.set("nx_refresh", "r-a");
    let b = "";
    vi.spyOn(api, "post").mockImplementation(async () => { b = rawB(); return { accessToken: jwt(900), refreshToken: "r-a" } as never; });
    await expect(login("a@example.test", "fixture")).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(tokenStore.getAccess()).toBe(b); expect(tokenStore.getRefresh()).toBe("r-b");
  });
  it.each(["admin", "pin"])("%s support helper cannot re-origin its stash after raw B arrives", async mode => {
    tokenStore.set({ accessToken: jwt(600), refreshToken: "r-a" } as never); let b = "";
    vi.spyOn(api, "post").mockImplementation(async () => { b = rawB(); return { accessToken: jwt(900, { userId: "customer", actorUserId: "u1" }) } as never; });
    const pending = mode === "admin" ? startImpersonation({ targetTenantId: "customer" }) : startCustomerPinSupportAccess({ targetTenantId: "customer", pin: "fixture", reason: "test" });
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(tokenStore.getAccess()).toBe(b); expect(storage.get("nx_admin_access")).toBeUndefined();
  });
  it("Google completion accepts only its invocation context before token installation", async () => {
    const { completeGoogleSession } = await import("./googleLogin");
    const origin = captureBrowserSession(), b = rawB(), fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(completeGoogleSession({ accessToken: jwt(900), refreshToken: "r-a" } as never, { billing: false, plan: null }, false, origin)).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(tokenStore.getAccess()).toBe(b); expect(fetchMock).not.toHaveBeenCalled();
  });
  it("Google factor survives navigation without persisting source credentials and refuses replacement B", async () => {
    const { saveGoogleTwoFactor, readGoogleTwoFactor, assertGoogleTwoFactorSession } = await import("./googleLogin");
    await saveGoogleTwoFactor({ pendingToken: "pending-a", method: "TOTP" }, { billing: false, plan: null });
    const challenge = readGoogleTwoFactor()!;
    await expect(assertGoogleTwoFactorSession(challenge, captureBrowserSession())).resolves.toBeUndefined();
    const b = rawB();
    await expect(assertGoogleTwoFactorSession(challenge, captureBrowserSession())).rejects.toThrow("session changed");
    expect(tokenStore.getAccess()).toBe(b); expect(sessionStorage.get("nx_google_login_2fa")).not.toContain(b);
  });
  it("an unrelated public login cannot adopt another operation's cookie bootstrap receipt", async () => {
    platform(); const delayed = deferredResponse();
    const fetchMock = vi.fn().mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(json(200, { success: true, data: { accessToken: jwt(900), refreshToken: "r-a" } })); vi.stubGlobal("fetch", fetchMock);
    const oldSignIn = captureBrowserSession(); const access = getBrowserAccessToken();
    const b = platformJwt("b"); delayed.resolve(json(200, { success: true, data: { accessToken: b } })); await access;
    await expect(saveSignInTokens({ accessToken: jwt(900), refreshToken: "r-a" } as never, oldSignIn)).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(tokenStore.getAccess()).toBe(b); expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("concurrent authenticated callers may join their own initial cookie bootstrap", async () => {
    platform(); const delayed = deferredResponse(), b = platformJwt("b");
    const fetchMock = vi.fn().mockReturnValueOnce(delayed.promise).mockImplementation(async () => json(200, { success: true, data: { ok: true } })); vi.stubGlobal("fetch", fetchMock);
    const first = api.get("/api/v1/me"), second = api.get("/api/v1/thing");
    delayed.resolve(json(200, { success: true, data: { accessToken: b } }));
    await expect(Promise.all([first, second])).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("split-origin logout A then canonical login B bootstraps B back on the app origin", async () => {
    platform(); tokenStore.setPlatformAccess(platformJwt("a"));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, { success: true, data: { loggedOut: true } })));
    await logout(); expect(storage.size).toBe(0);
    const appStorage = storage; storage = new Map(); Object.assign(window.location, { origin: "https://login.nexadly.com" });
    const b = platformJwt("b"); let cookie = "";
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith("/platform-session/establish")) { cookie = b; return json(200, { success: true, data: { accessToken: b } }); }
      return json(200, { success: true, data: { accessToken: b, refreshToken: "r-b" } });
    }));
    await login("b@example.test", "fixture"); expect(tokenStore.getAccess()).toBe(b); expect(cookie).toBe(b);
    storage = appStorage; platform(); expect(tokenStore.getAccess()).toBeNull();
    const fetchMock = vi.fn().mockImplementation(async (url: string) => json(200, { success: true, data: url.endsWith("/platform-session/access") ? { accessToken: cookie } : { user: "b" } })); vi.stubGlobal("fetch", fetchMock);
    await expect(api.get("/api/v1/auth/me")).resolves.toEqual({ user: "b" }); expect(tokenStore.getAccess()).toBe(b);
    expect(new Headers(fetchMock.mock.calls[1][1].headers).get("Authorization")).toBe("Bearer " + b);
  });
});
