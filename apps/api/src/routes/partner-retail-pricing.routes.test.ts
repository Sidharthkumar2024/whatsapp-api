import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express, { type ErrorRequestHandler } from "express";
import type { Server } from "node:http";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

const m = vi.hoisted(() => ({ list: vi.fn(), save: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireTenantScope: (req: { tenantId?: string }, _res: unknown, next: (error?: unknown) => void) => next(req.tenantId ? undefined : new ApiError(ErrorCodes.FORBIDDEN, 403, "Tenant required.")),
}));
vi.mock("../services/partnerRetailPricing.service", async () => {
  const actual = await vi.importActual<typeof import("../services/partnerRetailPricing.service")>("../services/partnerRetailPricing.service");
  return { ...actual, listPartnerRetailPrices: m.list, savePartnerRetailPrice: m.save };
});
import router from "./partner-retail-pricing.routes";

let server: Server;
let origin: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers["x-test-role"]) Object.assign(req, {
      userId: "authenticated-owner", tenantId: "jwt-partner", userRole: req.headers["x-test-role"],
      partnerRole: req.headers["x-test-partner-role"] ?? "OWNER",
    });
    next();
  });
  app.use("/retail-prices", router);
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false })) as ErrorRequestHandler);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind.");
  origin = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });
beforeEach(() => { vi.clearAllMocks(); m.list.mockResolvedValue({ plans: [] }); m.save.mockResolvedValue({ id: "retail" }); });

const ownerHeaders = { "x-test-role": "WHITE_LABEL_ADMIN", "Content-Type": "application/json" };
const planId = "clpartnerplan0000000000001";
const body = { priceInPaisa: 10_000, currency: "INR", isActive: false, expectedUpdatedAt: null };

describe("partner retail pricing boundaries", () => {
  it("requires authentication, partner role and owner finance capability", async () => {
    expect((await fetch(`${origin}/retail-prices`)).status).toBe(401);
    expect((await fetch(`${origin}/retail-prices`, { headers: { "x-test-role": "BUSINESS_ADMIN" } })).status).toBe(403);
    for (const role of ["ADMIN", "STAFF"]) {
      expect((await fetch(`${origin}/retail-prices`, { headers: { ...ownerHeaders, "x-test-partner-role": role } })).status).toBe(403);
    }
    expect(m.list).not.toHaveBeenCalled();
  });

  it("reads only the authenticated partner even when a different scope is requested", async () => {
    expect((await fetch(`${origin}/retail-prices?partnerTenantId=foreign`, { headers: ownerHeaders })).status).toBe(200);
    expect(m.list).toHaveBeenCalledWith("jwt-partner");
  });

  it("binds saved prices and audit attribution to JWT context", async () => {
    const response = await fetch(`${origin}/retail-prices/${planId}`, { method: "PUT", headers: ownerHeaders, body: JSON.stringify({ ...body, displayName: "  Studio   Growth  " }) });
    expect(response.status).toBe(200);
    expect(m.save).toHaveBeenCalledWith(expect.objectContaining({ ...body, displayName: "Studio Growth", planId, partnerTenantId: "jwt-partner", updatedByUserId: "authenticated-owner" }));
  });

  it("rejects tenant overrides and unsupported currency before writing", async () => {
    for (const patch of [{ partnerTenantId: "foreign" }, { currency: "USD" }, { priceInPaisa: -1 }]) {
      expect((await fetch(`${origin}/retail-prices/${planId}`, { method: "PUT", headers: ownerHeaders, body: JSON.stringify({ ...body, ...patch }) })).status).toBe(400);
    }
    expect(m.save).not.toHaveBeenCalled();
  });
});
