import { api, authSession, login, logout, refreshAccessToken, tokenStore, uploadMobileMedia } from "./api";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { queueTextMessage, flushQueuedMessages, listQueuedMessages } from "./outbox";
import { sendOutboxText, isOutboxAccountCurrent } from "./outboxTransport";
import { useAuth } from "../store/auth";
jest.mock("@react-native-async-storage/async-storage", () => jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"));
jest.mock("expo-secure-store", () => {
  const values = new Map<string, string>();
  return { getItemAsync: jest.fn(async (key: string) => values.get(key) ?? null), setItemAsync: jest.fn(async (key: string, value: string) => { values.set(key, value); }), deleteItemAsync: jest.fn(async (key: string) => { values.delete(key); }) };
});
jest.mock("./push", () => ({ unregisterThisDevice: jest.fn(async () => undefined) }));
jest.mock("axios", () => {
  const instances: unknown[] = [];
  return { __instances: instances, create: () => {
    const handlers: Record<string, (value: unknown) => unknown> = {};
    const client = { handlers, post: jest.fn(), get: jest.fn(), request: jest.fn(), interceptors: { request: { use: (fn: (v: unknown) => unknown) => { handlers.request = fn; } }, response: { use: (success: (v: unknown) => unknown, error: (v: unknown) => unknown) => { handlers.success = success; handlers.error = error; } } } };
    instances.push(client); return client;
  } };
});
type Client = { post: jest.Mock; get: jest.Mock; request: jest.Mock; handlers: Record<string, (value: unknown) => Promise<unknown>> };
const clients = (jest.requireMock("axios") as { __instances: Client[] }).__instances;
const network = jest.fn();
const A = { accessToken: "access-A", refreshToken: "refresh-A" }, B = { accessToken: "access-B", refreshToken: "refresh-B" };
function deferred<T>() { let resolve!: (value: T) => void, reject!: (reason: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
async function reached(check: () => boolean) { for (let i = 0; i < 100 && !check(); i++) await Promise.resolve(); expect(check()).toBe(true); }
const envelope = (tokens: typeof A) => ({ data: { success: true, data: tokens } });
beforeEach(async () => {
  jest.clearAllMocks(); await AsyncStorage.clear(); await tokenStore.clear();
  clients[1].post.mockReset().mockResolvedValue({ data: { success: true, data: {} } });
  clients[0].post.mockImplementation(async (url: string, body: unknown, config: object) => {
    const prepared = await clients[0].handlers.request({ ...config, url, headers: {} });
    const data = await network(url, body, prepared);
    return clients[0].handlers.success({ data: { success: true, data }, config: prepared });
  });
});
it("discards late refresh success after logout/sign-in and preserves the newer tokens", async () => {
  await tokenStore.set(A); const response = deferred<ReturnType<typeof envelope>>(); clients[1].post.mockReturnValueOnce(response.promise);
  const refreshing = refreshAccessToken(); await reached(() => clients[1].post.mock.calls.length === 1);
  await tokenStore.clear(); await tokenStore.set(B); response.resolve(envelope({ accessToken: "late-A", refreshToken: "late-refresh-A" }));
  expect(await refreshing).toBeNull(); expect(await tokenStore.getAccess()).toBe(B.accessToken); expect(await tokenStore.getRefresh()).toBe(B.refreshToken);
});
it("does not erase a newer account when an earlier refresh fails", async () => {
  await tokenStore.set(A); const response = deferred<ReturnType<typeof envelope>>(); clients[1].post.mockReturnValueOnce(response.promise);
  const refreshing = refreshAccessToken(); await reached(() => clients[1].post.mock.calls.length === 1);
  await tokenStore.set(B); response.reject(new Error("old session rejected")); expect(await refreshing).toBeNull(); expect(await tokenStore.getAccess()).toBe(B.accessToken);
});
it("scopes concurrent refresh promises to the session and refresh token", async () => {
  await tokenStore.set(A); const first = deferred<ReturnType<typeof envelope>>(), second = deferred<ReturnType<typeof envelope>>();
  clients[1].post.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const refreshingA = refreshAccessToken(); await reached(() => clients[1].post.mock.calls.length === 1);
  await tokenStore.set(B); const refreshingB = refreshAccessToken(); await reached(() => clients[1].post.mock.calls.length === 2);
  first.resolve(envelope(A)); await refreshingA; const joinedB = refreshAccessToken(); await reached(() => clients[1].post.mock.calls.length === 2);
  second.resolve(envelope({ accessToken: "new-B", refreshToken: "new-refresh-B" }));
  expect(await refreshingB).toEqual({ accessToken: "new-B", refreshToken: "new-refresh-B" }); await joinedB;
  expect(clients[1].post).toHaveBeenCalledTimes(2); expect(await tokenStore.getAccess()).toBe("new-B");
});
it("rejects old request auth errors without refreshing or replaying as a newer user", async () => {
  await tokenStore.set(A); const generation = authSession.generation(); await tokenStore.set(B);
  await expect(clients[0].handlers.error({ config: { url: "/api/v1/conversations", _nexaFlowGeneration: generation }, response: { status: 401 } })).rejects.toMatchObject({ code: "RESPONSE_ACCOUNT_CHANGED" });
  expect(clients[1].post).not.toHaveBeenCalled(); expect(clients[0].request).not.toHaveBeenCalled();
});
it("pins generic commands to the session at method invocation before interceptor awaits", async () => {
  await tokenStore.set(A); const result = api.post("/api/v1/conversations/chat/messages", { body: "old draft" }); authSession.begin();
  await expect(result).rejects.toMatchObject({ code: "ACCOUNT_CHANGED" }); expect(network).not.toHaveBeenCalled();
});
it("rejects a late login result without replacing a completed newer login", async () => {
  const old = deferred<unknown>(); network.mockImplementation((_url: string, body: { email: string }) => body.email === "a@example.test" ? old.promise : { ...B, user: { id: "b", tenantId: "tenant-b", role: "AGENT" } });
  const loginA = login("a@example.test", "fixture-password"); await reached(() => network.mock.calls.length === 1);
  await login("b@example.test", "fixture-password"); old.resolve({ ...A, user: { id: "a", tenantId: "tenant-a", role: "AGENT" } });
  await expect(loginA).rejects.toMatchObject({ code: "RESPONSE_ACCOUNT_CHANGED" }); expect(await tokenStore.getAccess()).toBe(B.accessToken);
});
it("clears logout locally first and never clears a later login after a late response", async () => {
  const response = deferred<unknown>(); clients[1].post.mockReturnValueOnce(response.promise);
  await tokenStore.set(A); const loggingOut = logout(); await reached(() => clients[1].post.mock.calls.length === 1);
  expect(clients[1].post).toHaveBeenCalledWith(expect.stringContaining("/auth/logout"), { refreshToken: A.refreshToken }, { withCredentials: false });
  expect(await tokenStore.getAccess()).toBeNull(); await tokenStore.set(B); response.resolve({ data: { success: true } }); await loggingOut;
  expect(await tokenStore.getAccess()).toBe(B.accessToken);
});
it("refreshes the current session with a token CAS without changing its generation", async () => {
  await tokenStore.set(A); const generation = authSession.generation(); clients[1].post.mockResolvedValueOnce(envelope(B));
  expect(await refreshAccessToken()).toEqual(B); expect(authSession.generation()).toBe(generation); expect(await tokenStore.getRefresh()).toBe(B.refreshToken);
});
it("waits for all old storage writes after one failure before a newer account writes", async () => {
  const original = jest.mocked(SecureStore.setItemAsync).getMockImplementation()!;
  const slow = deferred<void>(); let siblingStarted = false;
  jest.mocked(SecureStore.setItemAsync).mockImplementationOnce(async () => { throw new Error("native write failed"); }).mockImplementationOnce(async (key, value) => { siblingStarted = true; await slow.promise; await original(key, value); });
  const old = tokenStore.set(A).then(() => null, error => error as Error); await reached(() => siblingStarted);
  let nextFinished = false; const next = tokenStore.set(B).then(() => { nextFinished = true; });
  for (let i = 0; i < 20; i++) await Promise.resolve(); expect(nextFinished).toBe(false);
  slow.resolve(); expect(await old).toBeInstanceOf(Error); await next;
  expect(await tokenStore.getAccess()).toBe(B.accessToken); expect(await tokenStore.getRefresh()).toBe(B.refreshToken);
});
it("cancels an upload after file reading if the account changes before dispatch", async () => {
  await tokenStore.set(A); const blob = deferred<Blob>();
  const fetcher = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce({ blob: () => blob.promise } as Response);
  const uploading = uploadMobileMedia({ uri: "file:///fixture.jpg", fileName: "fixture.jpg", mimeType: "image/jpeg", kind: "image" });
  await reached(() => fetcher.mock.calls.length === 1); await tokenStore.set(B); blob.resolve(new Blob(["fixture"]));
  await expect(uploading).rejects.toMatchObject({ code: "ACCOUNT_CHANGED" }); expect(fetcher).toHaveBeenCalledTimes(1); fetcher.mockRestore();
});
it("does not expose an earlier upload response to a later account", async () => {
  await tokenStore.set(A); const response = deferred<Response>();
  const fetcher = jest.spyOn(globalThis, "fetch").mockResolvedValueOnce({ blob: async () => new Blob(["fixture"]) } as Response).mockReturnValueOnce(response.promise);
  const uploading = uploadMobileMedia({ uri: "file:///fixture.jpg", fileName: "fixture.jpg", mimeType: "image/jpeg", kind: "image" });
  await reached(() => fetcher.mock.calls.length === 2); await tokenStore.set(B); response.resolve({ ok: true, json: async () => ({ success: true, data: { url: "https://example.test/old-private-file", mimeType: "image/jpeg" } }) } as Response);
  await expect(uploading).rejects.toMatchObject({ code: "ACCOUNT_CHANGED" }); fetcher.mockRestore();
});
it("clears a partial credential pair before allowing further reads", async () => {
  jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error("native write failed"));
  await expect(tokenStore.set(A)).rejects.toThrow("native write failed");
  expect(await tokenStore.getAccess()).toBeNull(); expect(await tokenStore.getRefresh()).toBeNull();
});
it("waits for a delayed delete after its sibling fails before a later sign-in writes", async () => {
  await tokenStore.set(A); const original = jest.mocked(SecureStore.deleteItemAsync).getMockImplementation()!, slow = deferred<void>(); let started = false;
  jest.mocked(SecureStore.deleteItemAsync).mockRejectedValueOnce(new Error("native delete failed")).mockImplementationOnce(async key => { started = true; await slow.promise; await original(key); });
  const clearing = tokenStore.clear().then(() => null, error => error as Error); await reached(() => started);
  let done = false; const next = tokenStore.set(B).then(() => { done = true; });
  for (let i = 0; i < 20; i++) await Promise.resolve(); expect(done).toBe(false); slow.resolve(); await clearing; await next;
  expect(await tokenStore.getAccess()).toBe(B.accessToken); expect(await tokenStore.getRefresh()).toBe(B.refreshToken);
});
it("revokes a valid refresh-only restored session without requiring an access bearer", async () => {
  await tokenStore.set(A); await SecureStore.deleteItemAsync("nx_access");
  await logout(); expect(clients[1].post).toHaveBeenCalledWith(expect.stringContaining("/auth/logout"), { refreshToken: A.refreshToken }, { withCredentials: false });
  expect(await tokenStore.getRefresh()).toBeNull();
});
it("revokes queued logout A even if B's intent advances while an older read blocks storage", async () => {
  await tokenStore.set(A); const read = deferred<string | null>(); let started = false;
  jest.mocked(SecureStore.getItemAsync).mockImplementationOnce(async () => { started = true; return read.promise; });
  const reading = tokenStore.getAccess(); await reached(() => started);
  const loggingOut = logout(), replacement = tokenStore.set(B); read.resolve(A.accessToken);
  await reading; await loggingOut; await replacement;
  expect(clients[1].post).toHaveBeenCalledWith(expect.stringContaining("/auth/logout"), { refreshToken: A.refreshToken }, { withCredentials: false });
  expect(await tokenStore.getAccess()).toBe(B.accessToken); expect(await tokenStore.getRefresh()).toBe(B.refreshToken);
});
it("holds a dispatched outbox send after an account switch instead of automatically resending", async () => {
  const owner = { userId: "user-a", tenantId: "tenant-a" };
  const user = { id: owner.userId, tenantId: owner.tenantId, role: "AGENT", name: "Fixture", email: "a@example.test" };
  await tokenStore.set(A); useAuth.setState({ user, hydrating: false, signingIn: false });
  await queueTextMessage({ ...owner, conversationId: "chat-a", body: "Only one attempt" });
  const response = deferred<unknown>(); network.mockReturnValueOnce(response.promise);
  const args = { ...owner, isCurrent: () => isOutboxAccountCurrent(owner), send: sendOutboxText };
  const flushing = flushQueuedMessages(args); await reached(() => network.mock.calls.length === 1);
  await tokenStore.set(B); useAuth.setState({ user: { ...user, id: "user-b", tenantId: "tenant-b" } }); response.resolve({ id: "accepted-message-a" }); await flushing;
  expect((await listQueuedMessages(owner))[0].state).toBe("held");
  await tokenStore.set(A); useAuth.setState({ user }); await flushQueuedMessages(args);
  expect(network).toHaveBeenCalledTimes(1); expect((await listQueuedMessages(owner))[0].state).toBe("held");
});

it("preserves first-page and cursor-page metadata through the existing GET client", async () => {
  clients[0].get.mockResolvedValueOnce({ data: { success: true, data: [{ id: "one" }], pagination: { total: 2, nextCursor: "opaque+/=" } } })
    .mockResolvedValueOnce({ data: { success: true, data: [{ id: "two" }], pagination: { nextCursor: null, hasMore: false } } });
  expect(await api.getPage<{ id: string }>("/api/v1/conversations?limit=100")).toEqual({ data: [{ id: "one" }], nextCursor: "opaque+/=", hasMore: true });
  expect(await api.getPage<{ id: string }>("/api/v1/conversations?cursor=opaque")).toEqual({ data: [{ id: "two" }], nextCursor: null, hasMore: false });
  expect(clients[0].get.mock.calls.at(-1)?.[1]).toMatchObject({ _nexaFlowGeneration: authSession.generation() });
});
it("rejects absent or inconsistent metadata rather than inventing the end of Inbox history", async () => {
  for (const pagination of [undefined, {}, { nextCursor: "" }, { nextCursor: 1 }, { nextCursor: "next", hasMore: false }, { nextCursor: null, hasMore: true }]) {
    clients[0].get.mockResolvedValueOnce({ data: { success: true, data: [], pagination } });
    await expect(api.getPage("/api/v1/conversations")).rejects.toMatchObject({ code: "INVALID_PAGE" });
  }
});
it("rejects a late paginated read after account switching without a new transport or replay", async () => {
  await tokenStore.set(A);
  const response = deferred<unknown>(); let reachedNetwork = false;
  clients[0].get.mockImplementationOnce(async (url: string, config: object) => {
    const prepared = await clients[0].handlers.request({ ...config, url, headers: {} });
    reachedNetwork = true; const data = await response.promise;
    return clients[0].handlers.success({ data, config: prepared });
  });
  const reading = api.getPage("/api/v1/conversations?cursor=old");
  await reached(() => reachedNetwork); await tokenStore.set(B);
  response.resolve({ success: true, data: [{ id: "private-old" }], pagination: { nextCursor: null } });
  await expect(reading).rejects.toMatchObject({ code: "RESPONSE_ACCOUNT_CHANGED" });
  expect(clients[0].request).not.toHaveBeenCalled();
});
