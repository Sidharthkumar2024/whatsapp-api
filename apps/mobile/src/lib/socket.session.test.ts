import { subscribe, disconnectSocket } from "./socket";
import { tokenStore, refreshAccessToken } from "./api";
import { io } from "socket.io-client";
let mockGeneration = 0;
jest.mock("./api", () => ({ API_BASE: "https://example.test", authSession: { generation: () => mockGeneration }, tokenStore: { getAccess: jest.fn() }, refreshAccessToken: jest.fn() }));
jest.mock("socket.io-client", () => ({ io: jest.fn() }));
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function socket() { return { connected: true, auth: {}, on: jest.fn(), off: jest.fn(), connect: jest.fn(), disconnect: jest.fn(), removeAllListeners: jest.fn() }; }
beforeEach(() => { disconnectSocket(); jest.clearAllMocks(); mockGeneration++; });
it("cannot open an old-account socket when a secure-store read returns after disconnect", async () => {
  const token = deferred<string | null>(); jest.mocked(tokenStore.getAccess).mockReturnValue(token.promise);
  const unsubscribe = subscribe("message:received", jest.fn()); disconnectSocket(); mockGeneration++; token.resolve("old-A"); await tick();
  expect(io).not.toHaveBeenCalled(); unsubscribe();
});
it("does not join an earlier account's pending connection or overwrite the newer socket", async () => {
  const old = deferred<string | null>(), next = socket(); jest.mocked(tokenStore.getAccess).mockReturnValueOnce(old.promise).mockResolvedValueOnce("new-B"); jest.mocked(io).mockReturnValue(next as unknown as ReturnType<typeof io>);
  const a = subscribe("message:received", jest.fn()); disconnectSocket(); mockGeneration++;
  const b = subscribe("message:received", jest.fn()); await tick(); old.resolve("old-A"); await tick();
  expect(io).toHaveBeenCalledTimes(1); expect(jest.mocked(io).mock.calls[0][1]).toMatchObject({ auth: { token: "new-B" } }); expect(next.disconnect).not.toHaveBeenCalled(); a(); b();
});
it("cannot reconnect the earlier socket after its auth refresh finishes late", async () => {
  const old = socket(), refreshed = deferred<{ accessToken: string; refreshToken: string } | null>();
  jest.mocked(tokenStore.getAccess).mockResolvedValue("old-A"); jest.mocked(io).mockReturnValue(old as unknown as ReturnType<typeof io>); jest.mocked(refreshAccessToken).mockReturnValue(refreshed.promise);
  const stop = subscribe("message:received", jest.fn()); await tick();
  const callback = old.on.mock.calls.find(([event]) => event === "connect_error")![1] as (error: Error) => void;
  const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined); callback(new Error("Authentication required")); disconnectSocket(); mockGeneration++;
  refreshed.resolve({ accessToken: "late-A", refreshToken: "late-refresh-A" }); await tick(); expect(old.connect).not.toHaveBeenCalled(); warn.mockRestore(); stop();
});
it("shares a same-account socket while its first handshake is still pending", async () => {
  const pending = socket(); pending.connected = false;
  jest.mocked(tokenStore.getAccess).mockResolvedValue("account-A"); jest.mocked(io).mockReturnValue(pending as unknown as ReturnType<typeof io>);
  const a = subscribe("message:received", jest.fn()); await tick();
  const b = subscribe("conversation:updated", jest.fn()); await tick();
  expect(io).toHaveBeenCalledTimes(1); expect(pending.on).toHaveBeenCalledWith("message:received", expect.any(Function)); expect(pending.on).toHaveBeenCalledWith("conversation:updated", expect.any(Function));
  disconnectSocket(); expect(pending.disconnect).toHaveBeenCalledTimes(1); a(); b();
});
