import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ApiError, Permissions } from "@nexaflow/shared";
import { ZodError } from "zod";

const m = vi.hoisted(() => ({ bind: vi.fn(), list: vi.fn(), options: vi.fn(), remove: vi.fn(), audit: vi.fn() }));
vi.mock("../services/shiprocketShipment.service", async original => ({
  ...await original<typeof import("../services/shiprocketShipment.service")>(),
  bindShiprocketShipment: m.bind, listShiprocketShipments: m.list, shiprocketConversationOptions: m.options, removeShiprocketShipment: m.remove,
}));
vi.mock("../middleware/auth", () => ({ requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(), requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
import integrations from "./integrations.routes";

let server: Server;
let base: string;
const shipment = { orderId: "order-1", conversationId: "chat-1", providerOrderId: "store-42", awb: "AWB42" };
beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, { tenantId: "tenant-a", userId: "user-a", userRole: req.get("x-role") || "BUSINESS_ADMIN",
      ...(req.get("x-permissions") ? { customRole: { permissions: req.get("x-permissions")!.split(","), chatScope: "assigned", numberIds: ["number-a"] } } : {}) });
    next();
  });
  app.use(integrations);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ success: false }));
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test server");
  base = `http://127.0.0.1:${address.port}/integration-1/shiprocket`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.resetAllMocks(); m.bind.mockResolvedValue({ id: "binding-1", ...shipment }); m.list.mockResolvedValue([]); m.options.mockResolvedValue([]); });

it("derives the tenant/user from authentication and passes number restrictions to binding lookup", async () => {
  const permissions = [Permissions.INTEGRATION_MANAGE, Permissions.CONVERSATION_READ, Permissions.COMMERCE_MANAGE].join(",");
  const result = await fetch(`${base}/shipments`, { method: "POST", headers: { "content-type": "application/json", "x-permissions": permissions }, body: JSON.stringify(shipment) });
  expect(result.status).toBe(201);
  expect(m.bind).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", integrationId: "integration-1", userId: "user-a", shipment,
    chatAccess: expect.objectContaining({ numberIds: ["number-a"] }) }));
  expect(m.audit).toHaveBeenCalledOnce();
});

it("rejects attempted tenant override and members without commerce/read/integration permissions", async () => {
  const send = (body: unknown, headers: Record<string, string> = {}) => fetch(`${base}/shipments`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  expect((await send({ ...shipment, tenantId: "tenant-b" })).status).toBe(400);
  expect((await send(shipment, { "x-role": "AGENT" })).status).toBe(403);
  expect((await send(shipment, { "x-permissions": Permissions.INTEGRATION_MANAGE })).status).toBe(403);
  expect(m.bind).not.toHaveBeenCalled();
});

it("keeps a cross-tenant or mismatched order rejection and requires an order for dropdown options", async () => {
  m.bind.mockRejectedValueOnce(new ApiError("NOT_FOUND", 404, "Unavailable order"));
  const result = await fetch(`${base}/shipments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(shipment) });
  expect(result.status).toBe(404);
  expect((await fetch(`${base}/shipment-options`)).status).toBe(400);
  expect((await fetch(`${base}/shipment-options?orderId=order-1`)).status).toBe(200);
  expect(m.options).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", orderId: "order-1", integrationId: "integration-1" }));
});
