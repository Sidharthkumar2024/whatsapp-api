import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io } from "socket.io-client";
import { afterEach, expect, it, vi } from "vitest";
import { UserRole } from "@nexaflow/shared";

process.env.JWT_SECRET ??= "local-realtime-test-secret-for-signing-jwt";

const mocks = vi.hoisted(() => ({ domain: vi.fn(), versions: new Map<string, number>() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  domain: { findUnique: mocks.domain },
  user: { findUnique: async ({ where }: { where: { id: string } }) => ({
    authSessionVersion: mocks.versions.get(where.id) ?? 0,
  }) },
} }));
vi.mock("redis", () => ({ createClient: () => { throw new Error("No test Redis adapter"); } }));
vi.mock("./redis", () => ({ getAuthContext: async (userId: string) => ({ userStatus: "ACTIVE", tenantId: userId }) }));
vi.mock("../services/platformSession.service", () => ({ isPlatformSessionActive: vi.fn() }));
vi.mock("../services/conversationAccess", () => ({ conversationViewers: vi.fn() }));

const { authService } = await import("../services/auth.service");
const { attachRealtime, closeRealtime, disconnectAccountSessionVersion, emitToUser } = await import("./realtime");

afterEach(async () => {
  await closeRealtime();
  mocks.versions.clear();
});

it("reflects the approved polling origin and binds actual websocket sessions to its tenant", async () => {
  const origin = "https://www.customer.example";
  mocks.domain.mockImplementation(async ({ where }) => where.domain === "www.customer.example" ? {
    status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE", partnerTenantId: "reseller-a",
    tenant: { id: "tenant-a", type: "BUSINESS", status: "ACTIVE", parentTenant: { id: "reseller-a", type: "WHITE_LABEL", status: "ACTIVE" } },
  } : null);
  const server = createServer();
  await attachRealtime(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const poll = await fetch(`${base}/realtime/?EIO=4&transport=polling`, { headers: { Origin: origin } });
  expect(poll.status).toBe(200);
  expect(poll.headers.get("access-control-allow-origin")).toBe(origin);
  expect(await poll.text()).toMatch(/^0\{/);

  async function connect(userId: string, from: string): Promise<string> {
    const client = io(base, { path: "/realtime", transports: ["websocket"], forceNew: true, reconnection: false,
      autoConnect: false, timeout: 2_000, extraHeaders: { Origin: from },
      auth: { token: authService.generateAccessToken(userId, UserRole.BUSINESS_ADMIN) } });
    try {
      const result = new Promise<string>((resolve) => {
        client.once("connect", () => resolve("connected"));
        client.once("connect_error", (error) => resolve(error.message));
      });
      client.connect();
      return await result;
    } finally { client.close(); }
  }
  expect(await connect("tenant-a", origin)).toBe("connected");
  expect(await connect("tenant-b", origin)).toMatch(/this customer portal/);
  expect(await connect("tenant-a", "https://foreign.example")).toMatch(/websocket error/);
});

it("disconnects the prior session version and accepts the new version after a password reset", async () => {
  const server = createServer();
  await attachRealtime(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const userId = "reset-user";
  const connect = (authSessionVersion: number) => io(base, {
    path: "/realtime", transports: ["websocket"], forceNew: true, reconnection: false,
    timeout: 2_000,
    auth: { token: authService.generateAccessToken(userId, UserRole.BUSINESS_ADMIN, undefined, undefined, authSessionVersion) },
  });
  const previous = connect(0);
  await once(previous, "connect");
  await vi.waitFor(() => {
    expect(previous.connected).toBe(true);
  });

  mocks.versions.set(userId, 1);
  const disconnected = once(previous, "disconnect");
  disconnectAccountSessionVersion(userId, 0);
  await disconnected;
  expect(previous.connected).toBe(false);

  const rejected = connect(0);
  const [error] = await once(rejected, "connect_error");
  expect(error.message).toBe("Session has been revoked");
  rejected.close();

  const fresh = connect(1);
  await once(fresh, "connect");
  disconnectAccountSessionVersion(userId, 0);
  expect(fresh.connected).toBe(true);
  const received = vi.fn();
  fresh.on("message:status", received);
  await vi.waitFor(() => {
    emitToUser(userId, "message:status", { status: "delivered" });
    expect(received).toHaveBeenCalledWith({ status: "delivered" });
  });
  fresh.close();
});
