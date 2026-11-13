import type { Server as HttpServer } from "node:http";
import { afterEach, expect, it, vi } from "vitest";
import { attachRealtime, closeRealtime, emitToConversation } from "./realtime";

const mocks = vi.hoisted(() => ({
  use: vi.fn(),
  on: vi.fn(),
  to: vi.fn(),
  emit: vi.fn(),
  viewers: vi.fn(),
  authContext: vi.fn(),
  verifyAccessToken: vi.fn(),
  sessionActive: vi.fn(),
}));

vi.mock("socket.io", () => ({
  Server: class {
    use = mocks.use;
    on = mocks.on;
    to = mocks.to;
    close = (callback: () => void) => callback();
  },
}));
vi.mock("redis", () => ({ createClient: () => { throw new Error("No test Redis adapter"); } }));
vi.mock("./redis", () => ({ getAuthContext: mocks.authContext }));
vi.mock("../services/auth.service", () => ({
  authService: { verifyAccessToken: mocks.verifyAccessToken },
}));
vi.mock("../services/platformSession.service", () => ({ isPlatformSessionActive: mocks.sessionActive }));
vi.mock("../services/conversationAccess", () => ({ conversationViewers: mocks.viewers }));

afterEach(async () => {
  await closeRealtime();
  vi.clearAllMocks();
});

it("targets only authorized tenant-qualified user rooms and does not allow arbitrary room joins", async () => {
  mocks.verifyAccessToken.mockReturnValue({ userId: "agent-a", tenantId: "old-tenant" });
  mocks.to.mockReturnValue({ emit: mocks.emit });
  mocks.authContext.mockResolvedValue({ userStatus: "ACTIVE", tenantId: "tenant-a" });
  mocks.viewers.mockResolvedValue([{ id: "team-lead", maskPhone: false }, { id: "agent-a", maskPhone: false }]);
  await attachRealtime({} as HttpServer);

  const socket = { handshake: { auth: { token: "test-token" } }, join: vi.fn(), on: vi.fn() };
  const next = vi.fn();
  await mocks.use.mock.calls[0][0](socket, next);
  expect(next).toHaveBeenCalledWith();
  mocks.on.mock.calls.find(([event]) => event === "connection")?.[1](socket);
  await vi.waitFor(() => expect(socket.join).toHaveBeenCalledWith("tenant:tenant-a:user:agent-a"));
  expect(socket.join).not.toHaveBeenCalledWith("tenant:old-tenant:user:agent-a");
  expect(socket.on).not.toHaveBeenCalledWith("conversation:subscribe", expect.anything());

  const payload = { content: "private message" };
  emitToConversation("tenant-a", "conversation-1", "message:received", payload);
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(mocks.viewers).toHaveBeenCalledWith("tenant-a", "conversation-1");
  expect(mocks.to).toHaveBeenCalledOnce();
  expect(mocks.to).toHaveBeenCalledWith(["tenant:tenant-a:user:team-lead", "tenant:tenant-a:user:agent-a"]);
  expect(mocks.emit).toHaveBeenCalledWith("message:received", payload);

  mocks.viewers.mockResolvedValue([]);
  emitToConversation("tenant-b", "conversation-1", "message:received", payload);
  await new Promise<void>((resolve) => setImmediate(resolve));
  expect(mocks.to).toHaveBeenCalledOnce();
});

it("masks phone fields before delivering to a restricted room", async () => {
  const ownerEmit = vi.fn();
  const agentEmit = vi.fn();
  mocks.to.mockReturnValueOnce({ emit: ownerEmit }).mockReturnValueOnce({ emit: agentEmit });
  mocks.viewers.mockResolvedValue([{ id: "owner", maskPhone: false }, { id: "agent", maskPhone: true }]);
  await attachRealtime({} as HttpServer);

  const payload = { contact: { phoneNumber: "+91 5555551212" }, content: "Test message" };
  emitToConversation("tenant-a", "conversation-1", "message:received", payload);
  await vi.waitFor(() => expect(agentEmit).toHaveBeenCalledOnce());
  expect(mocks.to.mock.calls).toEqual([[["tenant:tenant-a:user:owner"]], [["tenant:tenant-a:user:agent"]]]);
  expect(ownerEmit).toHaveBeenCalledWith("message:received", payload);
  expect(agentEmit).toHaveBeenCalledWith("message:received", { contact: { phoneNumber: "+•• ••••••1212" }, content: "Test message" });
});

it("does not join tenant data rooms if the browser session is revoked during connection", async () => {
  mocks.verifyAccessToken.mockReturnValue({ userId: "agent-a", tenantId: "tenant-a", platformSessionId: "session-a" });
  mocks.authContext.mockResolvedValue({ userStatus: "ACTIVE", tenantId: "tenant-a" });
  mocks.sessionActive.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  await attachRealtime({} as HttpServer);

  const socket = { handshake: { auth: { token: "test-token" } }, connected: true, join: vi.fn(), disconnect: vi.fn() };
  const next = vi.fn();
  await mocks.use.mock.calls[0][0](socket, next);
  expect(next).toHaveBeenCalledWith();
  mocks.on.mock.calls.find(([event]) => event === "connection")?.[1](socket);

  await vi.waitFor(() => expect(socket.disconnect).toHaveBeenCalledWith(true));
  expect(socket.join.mock.calls).toEqual([["platform-session:session-a"]]);
});
