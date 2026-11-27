import { useAuth } from "./auth";
import { fetchMe, login, logout, tokenStore, type AuthUser } from "../lib/api";
let mockGeneration = 0;
jest.mock("../lib/api", () => ({ ApiClientError: class extends Error {}, authSession: { generation: () => mockGeneration }, fetchMe: jest.fn(), login: jest.fn(), logout: jest.fn(), tokenStore: { getAccess: jest.fn(async () => "fixture-token"), clear: jest.fn() } }));
jest.mock("../lib/socket", () => ({ disconnectSocket: jest.fn() }));
function deferred<T>() { let resolve!: (value: T) => void, reject!: (reason: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const A: AuthUser = { id: "a", tenantId: "tenant-a", role: "AGENT", name: "A", email: "a@example.test" }, B: AuthUser = { ...A, id: "b", tenantId: "tenant-b" };
beforeEach(() => { jest.clearAllMocks(); mockGeneration = 0; useAuth.setState({ user: null, hydrating: false, signingIn: false, error: null }); jest.mocked(logout).mockImplementation(async () => { mockGeneration++; }); });
it("does not restore an old hydrated account after logout and a newer login", async () => {
  const me = deferred<AuthUser | null>(); jest.mocked(fetchMe).mockReturnValue(me.promise);
  const hydrate = useAuth.getState().hydrate(); await Promise.resolve(); await useAuth.getState().signOut();
  jest.mocked(login).mockImplementation(async () => ({ accessToken: "b", refreshToken: "b", user: B, sessionGeneration: ++mockGeneration }));
  await useAuth.getState().signIn("b@example.test", "fixture"); me.resolve(A); await hydrate;
  expect(useAuth.getState().user?.id).toBe("b"); expect(tokenStore.clear).not.toHaveBeenCalled();
});
it("keeps a late earlier login result out of the current account", async () => {
  const old = deferred<Awaited<ReturnType<typeof login>>>();
  jest.mocked(login).mockImplementationOnce(() => { mockGeneration++; return old.promise; }).mockImplementationOnce(async () => ({ accessToken: "b", refreshToken: "b", user: B, sessionGeneration: ++mockGeneration }));
  const loginA = useAuth.getState().signIn("a@example.test", "fixture"); await useAuth.getState().signIn("b@example.test", "fixture");
  old.resolve({ accessToken: "a", refreshToken: "a", user: A, sessionGeneration: 1 }); expect(await loginA).toBe(false); expect(useAuth.getState().user?.id).toBe("b");
});
it("does not let an old login failure clear a newer loading state", async () => {
  const old = deferred<Awaited<ReturnType<typeof login>>>(), next = deferred<Awaited<ReturnType<typeof login>>>();
  jest.mocked(login).mockImplementationOnce(() => { mockGeneration++; return old.promise; }).mockImplementationOnce(() => { mockGeneration++; return next.promise; });
  const loginA = useAuth.getState().signIn("a@example.test", "fixture"), loginB = useAuth.getState().signIn("b@example.test", "fixture");
  old.reject(new Error("old failure")); await loginA; expect(useAuth.getState().signingIn).toBe(true); expect(useAuth.getState().error).toBeNull();
  next.resolve({ accessToken: "b", refreshToken: "b", user: B, sessionGeneration: 2 }); await loginB; expect(useAuth.getState().user?.id).toBe("b");
});
