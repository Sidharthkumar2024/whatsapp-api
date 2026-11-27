import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, TenantType, UserRole } from "@nexaflow/shared";
import wallets from "./wallets.routes";

const mocks = vi.hoisted(() => ({
  findTenant: vi.fn(),
  adjust: vi.fn(),
  settings: vi.fn(),
  transfer: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { tenant: { findUnique: mocks.findTenant } },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/wallet.service", () => ({
  adjustWallet: mocks.adjust,
  ensureWallet: vi.fn(),
  getWalletAlertStatus: vi.fn(),
  transferWalletCredits: mocks.transfer,
  updateWalletSettings: mocks.settings,
}));
vi.mock("../services/audit.service", () => ({
  logAudit: mocks.audit,
  extractRequestMeta: vi.fn(() => ({})),
}));
vi.mock("../services/postpaidStatement.service", () => ({ getPostpaidCycleStatement: vi.fn() }));
vi.mock("../services/walletPaymentMethod.service", () => ({
  customerWalletView: vi.fn(),
  hasVerifiedWalletPaymentMethod: vi.fn(() => false),
}));

describe("Wallet finance authorization", () => {
  const tenantId = "clwalletfinance000000001";
  const otherTenantId = "clwalletfinance000000002";
  const walletType = "WHATSAPP_USAGE";
  const requests = [
    {
      method: "POST",
      path: `/${tenantId}/adjust`,
      body: { walletType, direction: "CREDIT", amountCredits: 100, reason: "Reconcile credits" },
    },
    {
      method: "PATCH",
      path: `/${tenantId}/settings`,
      body: { walletType, lowBalanceThreshold: 75 },
    },
    {
      method: "POST",
      path: "/transfer",
      body: { walletType, fromTenantId: tenantId, toTenantId: otherTenantId, amountCredits: 50, reason: "Credit transfer" },
    },
  ];
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const partner = req.get("test-partner") === "1";
      Object.assign(req, {
        userId: "wallet-operator",
        userRole: partner ? UserRole.WHITE_LABEL_ADMIN : UserRole.SUPER_ADMIN,
        platformRole: req.get("test-platform-role"),
        ...(partner ? { tenantId, partnerRole: "OWNER" } : {}),
      });
      next();
    });
    app.use("/api/v1/wallets", wallets);
    app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
      res.status(error.statusCode ?? 500).json({ message: error.message });
    });
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Wallet test server failed to start.");
    origin = `http://127.0.0.1:${address.port}/api/v1/wallets`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  beforeEach(() => {
    vi.clearAllMocks();
    const entry = { wallet: { id: "wallet-id" }, transaction: { id: "transaction-id" } };
    mocks.findTenant.mockImplementation(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      type: where.id === tenantId ? TenantType.WHITE_LABEL : TenantType.BUSINESS,
      parentTenantId: where.id === tenantId ? null : tenantId,
    }));
    mocks.adjust.mockResolvedValue(entry);
    mocks.settings.mockResolvedValue(entry.wallet);
    mocks.transfer.mockResolvedValue({ from: entry, to: entry });
  });

  async function statuses(headers: Record<string, string>) {
    return Promise.all(requests.map(async ({ method, path, body }) => {
      const response = await fetch(origin + path, {
        method,
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
      await response.text();
      return response.status;
    }));
  }

  it.each(["AUDITOR", "OPERATIONS", "SUPPORT"])("denies all wallet writes for %s before loading a tenant", async (role) => {
    expect(await statuses({ "test-platform-role": role })).toEqual([403, 403, 403]);
    expect(mocks.findTenant).not.toHaveBeenCalled();
    expect(mocks.adjust).not.toHaveBeenCalled();
    expect(mocks.settings).not.toHaveBeenCalled();
    expect(mocks.transfer).not.toHaveBeenCalled();
  });

  it.each(["OWNER", "FINANCE"])("preserves wallet writes for %s", async (role) => {
    expect(await statuses({ "test-platform-role": role })).toEqual([200, 200, 200]);
  });

  it("keeps partner settings and transfers scoped while balance adjustments require platform finance", async () => {
    expect(await statuses({ "test-partner": "1" })).toEqual([403, 200, 200]);
  });
});
