import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io } from "socket.io-client";
import { afterEach, expect, it, vi } from "vitest";
import { attachRealtime, closeRealtime } from "./realtime";

const mocks = vi.hoisted(() => ({ domain: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { domain: { findUnique: mocks.domain } } }));
vi.mock("redis", () => ({ createClient: () => { throw new Error("No test Redis adapter"); } }));
vi.mock("./redis", () => ({ getAuthContext: async (userId: string) => ({ userStatus: "ACTIVE", tenantId: userId }) }));
vi.mock("../services/auth.service", () => ({ authService: { verifyAccessToken: (token: string) => ({ userId: token }) } }));
vi.mock("../services/platformSession.service", () => ({ isPlatformSessionActive: vi.fn() }));
vi.mock("../services/conversationAccess", () => ({ conversationViewers: vi.fn() }));

afterEach(async () => closeRealtime());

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

  async function connect(token: string, from: string): Promise<string> {
    const client = io(base, { path: "/realtime", transports: ["websocket"], forceNew: true, reconnection: false,
      autoConnect: false, timeout: 2_000, extraHeaders: { Origin: from }, auth: { token } });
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
