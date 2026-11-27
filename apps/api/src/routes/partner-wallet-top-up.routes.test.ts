import express, { type ErrorRequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ begin: vi.fn(), status: vi.fn(), verify: vi.fn() }));
vi.mock("../services/partnerWalletTopUp.service", () => ({
  beginPartnerWalletTopUp: mocks.begin, getPartnerWalletTopUp: mocks.status, verifyPartnerWalletTopUp: mocks.verify,
}));
import router from "./partner-wallet-top-up.routes";

let server: Server;
let origin: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.get("x-test-role")) Object.assign(req, {
      userId: "authenticated-owner", tenantId: "jwt-partner", userRole: "WHITE_LABEL_ADMIN",
      partnerRole: req.get("x-test-role"), ...(req.get("x-test-support") ? { actorUserId: "support-operator" } : {}),
    });
    next();
  });
  app.use("/funding", router);
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false })) as ErrorRequestHandler);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test HTTP server did not bind");
  origin = `http://127.0.0.1:${address.port}/funding`;
});
afterAll(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
beforeEach(() => vi.resetAllMocks());
const body = { amountPaise: 10_000, idempotencyKey: "4e4985f6-c404-420d-8ccf-d65012d2a199" };
const headers = { "Content-Type": "application/json", "x-test-role": "OWNER" };
const post = (patch: object, extraHeaders = {}) => fetch(`${origin}/checkout`, {
  method: "POST", headers: { ...headers, ...extraHeaders }, body: JSON.stringify({ ...body, ...patch }),
});

describe("partner funding ownership boundary", () => {
  it("allows only owners funding from their own authenticated session", async () => {
    expect((await fetch(origin)).status).toBe(401);
    for (const role of ["ADMIN", "STAFF"]) expect((await post({}, { "x-test-role": role })).status).toBe(403);
    expect((await post({}, { "x-test-support": "1" })).status).toBe(403);
    expect(mocks.begin).not.toHaveBeenCalled();
  });

  it("binds checkout to the owner and tenant from authentication", async () => {
    mocks.begin.mockResolvedValue({ available: true, order: null });
    const response = await post({});
    expect(response.status).toBe(200);
    expect(mocks.begin).toHaveBeenCalledExactlyOnceWith({ ...body, tenantId: "jwt-partner", userId: "authenticated-owner" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects tenant, amount and status overrides before creating a provider order", async () => {
    for (const patch of [{ tenantId: "foreign" }, { status: "SUCCEEDED" }, { amountPaise: 0 }, { amountPaise: 100.5 }, { idempotencyKey: "invalid" }]) {
      expect((await post(patch)).status).toBe(400);
    }
    expect(mocks.begin).not.toHaveBeenCalled();
  });

  it("passes only the authenticated owner and validated stored order reference to verification", async () => {
    const id = `c${"b".repeat(24)}`;
    mocks.verify.mockResolvedValue({ available: true, order: { id, status: "PENDING" } });
    const response = await fetch(`${origin}/orders/${id}/verify`, { method: "POST", headers, body: JSON.stringify({ tenantId: "foreign" }) });
    expect(response.status).toBe(200);
    expect(mocks.verify).toHaveBeenCalledExactlyOnceWith({ tenantId: "jwt-partner", userId: "authenticated-owner" }, id);
    expect((await fetch(`${origin}/orders/not-an-order/verify`, { method: "POST", headers })).status).toBe(400);
  });
});
