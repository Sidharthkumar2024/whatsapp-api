import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requireRole } from "../middleware/rbac";
import { UserRole } from "@nexaflow/shared";
import { partnerCustomerWhatsAppConnectionRouter, platformCustomerWhatsAppConnectionRouter } from "./customer-whatsapp-connection.routes";

const db = vi.hoisted(() => ({
  customer: vi.fn(), reset: vi.fn(), transaction: vi.fn(),
  number: vi.fn(), createNumber: vi.fn(), disableNumber: vi.fn(), bindHistory: vi.fn(), audit: vi.fn(),
}));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { tenant: { findFirst: db.customer }, $transaction: db.transaction },
}));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}), logAudit: db.audit }));

const connection = {
  id: "customer-1", wabaId: "waba-1", wabaPhoneNumber: "phone-1", wabaAccessToken: "encrypted-test-token",
  wabaDisplayPhoneNumber: "+1 555 555 0100", wabaAccountStatus: "ACTIVE", wabaTokenExpiresAt: null, metaBusinessId: "meta-1",
};
const disconnected = { id: connection.id, wabaId: null, wabaPhoneNumber: null, wabaAccessToken: null,
  wabaDisplayPhoneNumber: null, wabaAccountStatus: null, wabaTokenExpiresAt: null, metaBusinessId: null };
const tx = {
  tenant: { findFirst: db.customer, updateMany: db.reset },
  wabaNumber: { findUnique: db.number, create: db.createNumber, updateMany: db.disableNumber },
  $executeRaw: db.bindHistory,
};

let server: Server;
let origin: string;
const platformPath = `/tenants/${connection.id}/whatsapp-connection`;
const partnerPath = `/partner/customers/${connection.id}/whatsapp-connection`;
const ownerHeaders = { "x-user-role": "WHITE_LABEL_ADMIN", "x-partner-role": "OWNER" };

async function reset(path: string, revision: string, headers?: Record<string, string>, confirmation = "RESET") {
  return fetch(`${origin}${path}/reset`, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ revision, confirmation }),
  });
}

async function read(path: string, headers?: Record<string, string>) {
  const response = await fetch(origin + path, { headers });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return (await response.json()).data;
}

beforeAll(async () => {
  vi.stubEnv("JWT_SECRET", "test-secret-for-whatsapp-connection-revisions");
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, {
      userId: "operator-1", userRole: req.get("x-user-role") ?? "SUPER_ADMIN", tenantId: "partner-1",
      platformRole: req.get("x-platform-role") ?? "OWNER", partnerRole: req.get("x-partner-role") ?? "OWNER",
      actorUserId: req.get("x-test-support") ? "support-actor" : undefined,
    });
    next();
  });
  app.use("/tenants/:id/whatsapp-connection", requireRole(UserRole.SUPER_ADMIN), platformCustomerWhatsAppConnectionRouter);
  app.use("/partner/customers/:customerId/whatsapp-connection", requireRole(UserRole.WHITE_LABEL_ADMIN), partnerCustomerWhatsAppConnectionRouter);
  app.use((error: { statusCode?: number; name: string; message: string }, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? (error.name === "ZodError" ? 400 : 500)).json({ message: error.message });
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Local test server could not start.");
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>(resolve => server.close(() => resolve()));
});

beforeEach(() => {
  vi.resetAllMocks();
  db.customer.mockResolvedValue(connection);
  db.transaction.mockImplementation(work => work(tx));
  db.number.mockResolvedValue({ id: "primary-mirror", tenantId: connection.id });
  db.reset.mockResolvedValue({ count: 1 });
});

describe("managed customer WhatsApp connection", () => {
  it("shows a credential-free connection summary and keeps platform auditors read-only", async () => {
    const headers = { "x-platform-role": "AUDITOR" };
    expect(await read(platformPath, headers)).toEqual({ connected: true, phoneNumber: connection.wabaDisplayPhoneNumber,
      status: "ACTIVE", revision: null, canReset: false });
    expect((await reset(platformPath, "a".repeat(64), headers)).status).toBe(403);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("allows partner owners and admins to access only their owned BUSINESS children", async () => {
    const headers = { ...ownerHeaders, "x-partner-role": "ADMIN" };
    const view = await read(partnerPath, headers);
    expect(view).toEqual({ connected: true, phoneNumber: connection.wabaDisplayPhoneNumber,
      status: "ACTIVE", revision: expect.stringMatching(/^[a-f0-9]{64}$/), canReset: true });
    expect(db.customer.mock.calls[0][0].where).toEqual({ id: connection.id, type: "BUSINESS", parentTenantId: "partner-1",
      parentTenant: { is: { type: "WHITE_LABEL", status: "ACTIVE" } } });

    db.customer.mockResolvedValueOnce(null);
    const response = await reset(partnerPath, view.revision, headers);
    expect(response.status).toBe(404);
    expect(db.reset).not.toHaveBeenCalled();
  });

  it("blocks partner staff and support sessions before going to the database", async () => {
    expect((await fetch(origin + partnerPath, { headers: { ...ownerHeaders, "x-partner-role": "STAFF" } })).status).toBe(403);
    expect((await reset(partnerPath, "a".repeat(64), { ...ownerHeaders, "x-test-support": "1" })).status).toBe(403);
    expect(db.customer).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("requires confirmation and rejects a stale revision without changing the connection", async () => {
    const { revision } = await read(platformPath);
    expect((await reset(platformPath, revision, undefined, "yes")).status).toBe(400);
    db.customer.mockResolvedValue({ ...connection, wabaAccessToken: "new-test-token" });
    expect((await reset(platformPath, revision)).status).toBe(409);
    expect(db.disableNumber).not.toHaveBeenCalled();
    expect(db.reset).not.toHaveBeenCalled();
    expect(db.audit).not.toHaveBeenCalled();
  });

  it("preserves historical sender identity and clears the primary locally with one audit", async () => {
    const { revision } = await read(partnerPath, ownerHeaders);
    db.customer.mockResolvedValueOnce(connection).mockResolvedValueOnce(disconnected);
    const response = await reset(partnerPath, revision, ownerHeaders);
    expect(response.status).toBe(200);
    expect((await response.json()).data).toEqual({ connected: false, phoneNumber: null, status: null, revision: null, canReset: false });
    expect(db.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(db.bindHistory).toHaveBeenCalledWith(expect.anything(), "primary-mirror", connection.id);
    expect(db.disableNumber).toHaveBeenCalledWith({ where: { id: "primary-mirror", tenantId: connection.id },
      data: { isPrimary: false, status: "DISABLED", accessToken: null } });
    expect(db.reset).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: connection.id, parentTenantId: "partner-1", wabaAccessToken: connection.wabaAccessToken }),
      data: expect.objectContaining({ wabaPhoneNumber: null, wabaAccessToken: null, metaBusinessId: null }),
    }));
    expect(db.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tenantId: connection.id,
      userId: "operator-1", resource: "CustomerWhatsAppConnection", newValues: { connected: false, source: "partner" } }), tx);
  });

  it("reserves a legacy primary as disabled when the number has no saved row", async () => {
    const { revision } = await read(platformPath);
    db.customer.mockResolvedValueOnce(connection).mockResolvedValueOnce(disconnected);
    db.number.mockResolvedValueOnce(null);
    db.createNumber.mockResolvedValueOnce({ id: "legacy-mirror" });
    expect((await reset(platformPath, revision)).status).toBe(200);
    expect(db.createNumber).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      tenantId: connection.id, phoneNumberId: connection.wabaPhoneNumber, status: "DISABLED", isPrimary: false,
    }) }));
    expect(db.bindHistory).toHaveBeenCalledWith(expect.anything(), "legacy-mirror", connection.id);
  });
});
