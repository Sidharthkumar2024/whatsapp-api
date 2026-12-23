import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { Prisma } from "@nexaflow/db";
import { ApiError, TenantType, UserRole, WalletType } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import partnerOverview from "./admin-partner-overview.routes";
import wallets from "./wallets.routes";

const db = vi.hoisted(() => ({
  tenantLookup: vi.fn(), listPartners: vi.fn(), walletLookup: vi.fn(), walletUpdate: vi.fn(),
  ledgerEntry: vi.fn(), currencyLedger: vi.fn(), transaction: vi.fn(), audit: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    tenant: { findUnique: db.tenantLookup, findMany: db.listPartners },
    $transaction: db.transaction,
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: db.audit, extractRequestMeta: () => ({}) }));

const partnerId = "ckv89xei00001siv2n7bfqwgg";
const secondPartnerId = "ckv89xei00002siv2n7bfqwgg";
const directId = "ckv89xei00003siv2n7bfqwgg";
const unconfiguredId = "ckv89xei00004siv2n7bfqwgg";
const tenants = [
  { id: partnerId, type: TenantType.WHITE_LABEL, partnerModel: "RESELLER" },
  { id: secondPartnerId, type: TenantType.WHITE_LABEL, partnerModel: "HYBRID" },
  { id: directId, type: TenantType.DIRECT, partnerModel: null },
  { id: unconfiguredId, type: TenantType.WHITE_LABEL, partnerModel: null },
];
const reason = "Manual partner credit";
const partnerAdjustment = { walletType: WalletType.PARTNER_CREDIT, direction: "CREDIT", amountCredits: 25, reason };
const partnerTransfer = {
  walletType: WalletType.PARTNER_CREDIT, fromTenantId: partnerId, toTenantId: secondPartnerId, amountCredits: 25, reason,
};

let server: Server;
let api: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, {
      userId: "test-actor", userRole: req.get("x-test-user-role") ?? UserRole.SUPER_ADMIN,
      tenantId: partnerId, platformRole: req.get("x-test-platform-role") ?? null, partnerRole: "OWNER",
    });
    next();
  });
  app.use("/api/v1/admin/partner-overview", partnerOverview);
  app.use("/api/v1/wallets", wallets);
  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500)
      .json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Partner wallet HTTP fixture did not start.");
  api = `http://127.0.0.1:${address.port}/api/v1`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  db.tenantLookup.mockImplementation(async ({ where }) => tenants.find((tenant) => (
    tenant.id === where.id && (!where.type || where.type === tenant.type) &&
    (!where.partnerModel || tenant.partnerModel !== where.partnerModel.not)
  )) ?? null);
  db.listPartners.mockResolvedValue([]);
  db.walletLookup.mockImplementation(async ({ where }) => ({
    id: `wallet-${where.tenantId_type.tenantId}`, status: "ACTIVE", billingMode: "PREPAID", balanceCredits: 100,
  }));
  db.walletUpdate.mockImplementation(async ({ where, data }) => ({ id: where.id, ...data }));
  db.ledgerEntry.mockImplementation(async ({ data }) => ({ id: `entry-${data.walletId}`, ...data }));
  db.transaction.mockImplementation((work) => work({
    $queryRaw: async () => [],
    tenant: { findUnique: db.tenantLookup },
    wallet: { findUnique: db.walletLookup, update: db.walletUpdate },
    walletTransaction: { create: db.ledgerEntry },
    walletCurrencyLedger: { create: db.currencyLedger },
  }));
});

function post(path: string, body: object, platformRole?: string, userRole = UserRole.SUPER_ADMIN) {
  return fetch(`${api}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json", "x-test-user-role": userRole,
      ...(platformRole ? { "x-test-platform-role": platformRole } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("manual partner wallet credit authorization", () => {
  const overview = "/admin/partner-overview";
  const credit = (tenantId: string) => `${overview}/${tenantId}/credit`;
  const adjust = (tenantId: string) => `/wallets/${tenantId}/adjust`;

  it.each(["OWNER", "FINANCE", undefined])("allows %s platform access and audits the resulting ledger entry", async (role) => {
    const response = await post(`${credit(partnerId)}/`, { amountCredits: 25, reason: ` ${reason} ` }, role);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { tenantId: partnerId, balanceCredits: 125 } });
    expect(db.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }));
    expect(db.ledgerEntry).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: partnerId, actorUserId: "test-actor", type: "MANUAL_ADJUSTMENT", direction: "CREDIT", amountCredits: 25, reason,
    }) });
    expect(db.audit).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: partnerId, userId: "test-actor", resourceId: `wallet-${partnerId}`,
      newValues: { transactionId: `entry-wallet-${partnerId}`, manualCredit: 25, reason, balanceAfter: 125 },
    }));
  });

  it.each(["OPERATIONS", "SUPPORT", "AUDITOR"])("allows %s to read the report and blocks all three credit paths", async (role) => {
    expect((await fetch(`${api}${overview}`, { headers: { "x-test-platform-role": role } })).status).toBe(200);
    expect((await post(credit(partnerId), { amountCredits: 25, reason }, role)).status).toBe(403);
    expect((await post(adjust(partnerId), partnerAdjustment, role)).status).toBe(403);
    expect((await post("/wallets/transfer", partnerTransfer, role)).status).toBe(403);
    expect(db.transaction).not.toHaveBeenCalled();
    expect(db.audit).not.toHaveBeenCalled();
  });

  it("blocks partner owners from minting credits in partner or default usage wallets", async () => {
    const role = UserRole.WHITE_LABEL_ADMIN;
    expect((await post(credit(partnerId), { amountCredits: 25, reason }, undefined, role)).status).toBe(403);
    expect((await post(adjust(partnerId), partnerAdjustment, undefined, role)).status).toBe(403);
    expect((await post("/wallets/transfer", partnerTransfer, undefined, role)).status).toBe(403);
    expect(db.transaction).not.toHaveBeenCalled();

    const response = await post(adjust(partnerId), { direction: "CREDIT", amountCredits: 25, reason }, undefined, role);
    expect(response.status).toBe(403);
    expect(db.transaction).not.toHaveBeenCalled();
    expect(db.walletLookup).not.toHaveBeenCalled();
  });

  it("rejects non-partners or missing partner models before creating an adjustment or transfer entry", async () => {
    expect((await post(credit(directId), { amountCredits: 25, reason }, "FINANCE")).status).toBe(404);
    expect((await post(credit(unconfiguredId), { amountCredits: 25, reason }, "OWNER")).status).toBe(404);
    expect((await post(adjust(directId), partnerAdjustment, "FINANCE")).status).toBe(404);
    expect((await post("/wallets/transfer", { ...partnerTransfer, toTenantId: directId }, "FINANCE")).status).toBe(404);
    expect((await post("/wallets/transfer", { ...partnerTransfer, fromTenantId: directId }, "FINANCE")).status).toBe(404);
    expect(db.walletUpdate).not.toHaveBeenCalled();
    expect(db.ledgerEntry).not.toHaveBeenCalled();
    expect(db.audit).not.toHaveBeenCalled();
  });

  it("lets Finance use the generic adjustment and transfer between configured partner wallets", async () => {
    expect((await post(adjust(partnerId), partnerAdjustment, "FINANCE")).status).toBe(200);
    expect((await post("/wallets/transfer", partnerTransfer, "FINANCE")).status).toBe(200);
    expect(db.ledgerEntry.mock.calls.map(([{ data }]) => [data.tenantId, data.type, data.amountCredits])).toEqual([
      [partnerId, "MANUAL_ADJUSTMENT", 25], [partnerId, "TRANSFER_OUT", 25], [secondPartnerId, "TRANSFER_IN", 25],
    ]);
  });
});


it("prevents partner owners from granting themselves postpaid spending or clearing suspension", async () => {
  for (const patch of [{ creditLimit: 999_999 }, { billingMode: "POSTPAID" }, { status: "ACTIVE" }]) {
    const response = await fetch(`${api}/wallets/${partnerId}/settings`, {
      method: "PATCH", headers: { "Content-Type": "application/json", "x-test-user-role": UserRole.WHITE_LABEL_ADMIN },
      body: JSON.stringify(patch),
    });
    expect(response.status).toBe(403);
  }
  expect(db.transaction).not.toHaveBeenCalled();
  expect(db.walletUpdate).not.toHaveBeenCalled();
});
