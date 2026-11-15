import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, getBrowserAccessToken, refreshLocalAccessToken, tokenStore } from "./api";

function jwt(expInSeconds: number): string {
  const payload = Buffer.from(JSON.stringify({ userId: "u1", exp: Math.floor(Date.now() / 1000) + expInSeconds })).toString("base64url");
  return `h.${payload}.s`;
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("window", {
    location: { origin: "https://portal.example-partner.com" },
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    },
    atob: (s: string) => Buffer.from(s, "base64").toString("binary"),
    dispatchEvent: () => true,
  });
});

afterEach(() => {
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
