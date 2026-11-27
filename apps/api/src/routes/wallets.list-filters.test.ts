import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { ApiError, UserRole } from "@nexaflow/shared";

const mocks = vi.hoisted(() => ({ tenants: vi.fn(), tenantCount: vi.fn(), tenant: vi.fn(), transactions: vi.fn(), transactionCount: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  tenant: { findMany: mocks.tenants, count: mocks.tenantCount, findUnique: mocks.tenant },
  walletTransaction: { findMany: mocks.transactions, count: mocks.transactionCount },
  $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
} }));
vi.mock("../middleware/auth", () => ({ requireAuth: (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/wallet.service", () => ({ adjustWallet: vi.fn(), ensureWallet: vi.fn(), getWalletAlertStatus: vi.fn(), transferWalletCredits: vi.fn(), updateWalletSettings: vi.fn() }));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
vi.mock("../services/postpaidStatement.service", () => ({ getPostpaidCycleStatement: vi.fn() }));
vi.mock("../services/walletPaymentMethod.service", () => ({ customerWalletView: vi.fn(), hasVerifiedWalletPaymentMethod: vi.fn() }));

import router from "./wallets.routes";

describe("wallet list filters preserve partner ownership", () => {
  const partner = "clpartnerwallet00000000001";
  const customer = "clcustomerwallet0000000001";
  let server: Server; let origin: string;
  beforeAll(async () => {
    const app = express();
    app.use((req, _res, next) => { Object.assign(req, { userId: "owner", tenantId: partner, userRole: UserRole.WHITE_LABEL_ADMIN, partnerRole: "OWNER" }); next(); });
    app.use("/wallets", router);
    app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => res.status(error instanceof ZodError ? 400 : error instanceof ApiError ? error.statusCode : 500).end());
    await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
    const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture did not listen");
    origin = `http://127.0.0.1:${address.port}/wallets`;
  });
  afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
  beforeEach(() => {
    vi.resetAllMocks(); mocks.tenants.mockResolvedValue([]); mocks.tenantCount.mockResolvedValue(0);
    mocks.transactions.mockResolvedValue([]); mocks.transactionCount.mockResolvedValue(0);
    mocks.tenant.mockResolvedValue({ id: customer, type: "BUSINESS", parentTenantId: partner });
  });
  it("combines a trimmed case-insensitive name search with the partner scope", async () => {
    expect((await fetch(`${origin}?search=%20Acme%20`)).status).toBe(200);
    const where = { OR: [{ id: partner }, { parentTenantId: partner }], name: { contains: "Acme", mode: "insensitive" } };
    expect(mocks.tenantCount).toHaveBeenCalledWith({ where });
    expect(mocks.tenants).toHaveBeenCalledWith(expect.objectContaining({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }));
  });
  it("combines credit/debit and wallet-type filters with the authorized customer", async () => {
    expect((await fetch(`${origin}/${customer}/transactions?direction=DEBIT&walletType=PARTNER_CREDIT`)).status).toBe(200);
    const where = { tenantId: customer, direction: "DEBIT", wallet: { type: "PARTNER_CREDIT" } };
    expect(mocks.transactionCount).toHaveBeenCalledWith({ where });
    expect(mocks.transactions).toHaveBeenCalledWith(expect.objectContaining({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }));
  });
  it("rejects invalid directions and a foreign customer without listing transactions", async () => {
    expect((await fetch(`${origin}/${customer}/transactions?direction=REFUND`)).status).toBe(400);
    expect(mocks.transactions).not.toHaveBeenCalled();
    mocks.tenant.mockResolvedValue({ id: customer, type: "BUSINESS", parentTenantId: "foreign" });
    expect((await fetch(`${origin}/${customer}/transactions?direction=CREDIT`)).status).toBe(403);
    expect(mocks.transactionCount).not.toHaveBeenCalled();
  });
});
