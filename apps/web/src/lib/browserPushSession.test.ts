import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tokenStore } from "./api";
import { disableBrowserPushForSignOut } from "./browserPush";
let values: Map<string, string>;
const token = (userId: string) => "h." + Buffer.from(JSON.stringify({ userId, exp: Math.floor(Date.now()/1000)+900 })).toString("base64url") + ".s";
const device = { enabled: true, token: "device-a", endpoint: "https://push.example.test/a", userId: "a", tenantId: "tenant-a" };
beforeEach(() => {
  values = new Map();
  vi.stubGlobal("window", { location: { origin: "https://portal.example.test" }, caches: {}, localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key),
  }, dispatchEvent: () => true });
  vi.stubGlobal("location", window.location);
});
afterEach(() => { vi.unstubAllGlobals(); });
it("old logout cleanup cannot remove B's device after its cache read is delayed", async () => {
  tokenStore.set({ accessToken: token("a"), refreshToken: "r-a" } as never);
  let release!: (response: Response) => void;
  const read = new Promise<Response>(resolve => { release = resolve; });
  const remove = vi.fn(), unsubscribe = vi.fn(), fetchMock = vi.fn();
  vi.stubGlobal("caches", { match: () => read, has: async () => true, open: async () => ({ delete: remove }) });
  vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ scope: new URL("/nexa-browser-push/", location.origin).href, pushManager: { getSubscription: async () => ({ unsubscribe }) }, getNotifications: async () => [] }) } });
  vi.stubGlobal("fetch", fetchMock);
  const pending = disableBrowserPushForSignOut();
  tokenStore.set({ accessToken: token("b"), refreshToken: "r-b" } as never);
  release(new Response(JSON.stringify(device))); await pending;
  expect(remove).not.toHaveBeenCalled(); expect(unsubscribe).not.toHaveBeenCalled(); expect(fetchMock).not.toHaveBeenCalled();
});
it("normal logout still removes its cache, revokes its device and unsubscribes", async () => {
  const access = token("a"); tokenStore.set({ accessToken: access, refreshToken: "r-a" } as never);
  const remove = vi.fn(), unsubscribe = vi.fn(), fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, data: null }), { status: 200 }));
  vi.stubGlobal("caches", { match: async () => new Response(JSON.stringify(device)), has: async () => true, open: async () => ({ delete: remove }) });
  vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ scope: new URL("/nexa-browser-push/", location.origin).href, pushManager: { getSubscription: async () => ({ unsubscribe }) }, getNotifications: async () => [] }) } });
  vi.stubGlobal("fetch", fetchMock);
  await disableBrowserPushForSignOut();
  expect(remove).toHaveBeenCalledTimes(1); expect(unsubscribe).toHaveBeenCalledTimes(1); expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(new Headers(fetchMock.mock.calls[0][1].headers).get("Authorization")).toBe("Bearer " + access);
});
