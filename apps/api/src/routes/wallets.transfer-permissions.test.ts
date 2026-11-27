import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, UserRole, WalletType } from "@nexaflow/shared";
import walletsRouter from "./wallets.routes";

const mocks = vi.hoisted(() => ({ tenant: vi.fn(), transfer: vi.fn(), audit: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { tenant: { findUnique: mocks.tenant } } }));
vi.mock("../middleware/auth", () => ({ requireAuth: (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/wallet.service", () => ({
  adjustWallet: vi.fn(), ensureWallet: vi.fn(), getWalletAlertStatus: vi.fn(),
  transferWalletCredits: mocks.transfer, updateWalletSettings: vi.fn(),
}));
vi.mock("../services/postpaidStatement.service", () => ({ getPostpaidCycleStatement: vi.fn() }));
vi.mock("../services/audit.service", () => ({ logAudit: mocks.audit, extractRequestMeta: () => ({}) }));

describe("wallet transfer platform finance boundary", () => {
  let server: Server;
  let origin: string;
  const body = {
    fromTenantId: "cfromtenant0000000000000001", toTenantId: "ctotenant00000000000000001",
    amountCredits: 100, reason: "Approved account transfer",
  };
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      Object.assign(req, { userId: "finance-operator", userRole: UserRole.SUPER_ADMIN, platformRole: req.header("x-test-role") });
      next();
    });
    app.use("/wallets", walletsRouter);
    app.use((err: ApiError, _req: Request, res: Response, _next: NextFunction) => {
      res.status(err.statusCode ?? 500).json({ message: err.message });
    });
    await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Wallet permission test listener failed");
    origin = `http://127.0.0.1:${address.port}/wallets/transfer`;
  });
  afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tenant.mockImplementation(async ({ where }) => ({ id: where.id, parentTenantId: null, type: "BUSINESS" }));
    mocks.transfer.mockResolvedValue({ from: { wallet: { id: "from-wallet" }, transaction: { id: "out" } }, to: { transaction: { id: "in" } } });
  });
  it.each(["OPERATIONS", "SUPPORT", "AUDITOR"])("rejects %s before accessing wallets for every wallet type", async role => {
    for (const walletType of [undefined, WalletType.WHATSAPP_USAGE, WalletType.AI_CREDIT, WalletType.PARTNER_CREDIT]) {
      const response = await fetch(origin, { method: "POST", headers: { "Content-Type": "application/json", "x-test-role": role }, body: JSON.stringify({ ...body, walletType }) });
      expect(response.status).toBe(403);
    }
    expect(mocks.tenant).not.toHaveBeenCalled();
    expect(mocks.transfer).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
  it.each(["OWNER", "FINANCE"])("retains authorized %s transfers with tenant validation and audit", async role => {
    const response = await fetch(origin, { method: "POST", headers: { "Content-Type": "application/json", "x-test-role": role }, body: JSON.stringify(body) });
    expect(response.status).toBe(200);
    expect(mocks.tenant).toHaveBeenCalledTimes(2);
    expect(mocks.transfer).toHaveBeenCalledWith({ ...body, walletType: WalletType.WHATSAPP_USAGE, actorUserId: "finance-operator" });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ resource: "Wallet", resourceId: "from-wallet", userId: "finance-operator" }));
  });
});
