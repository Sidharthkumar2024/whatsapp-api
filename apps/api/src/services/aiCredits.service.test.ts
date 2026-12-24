import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ setting: vi.fn(), tenant: vi.fn(), wallet: vi.fn(), rules: vi.fn(), adjust: vi.fn(), ensure: vi.fn(), notify: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  platformSetting: { findUnique: m.setting, upsert: vi.fn() }, tenant: { findUnique: m.tenant }, wallet: { findUnique: m.wallet }, creditRule: { findMany: m.rules },
} }));
vi.mock("./wallet.service", () => ({ adjustWalletIdempotent: m.adjust, ensureWallet: m.ensure }));
vi.mock("./notification.service", () => ({ notifyTenantRoles: m.notify }));
vi.mock("./aiLimits.service", () => ({ assertAiSpendAllowed: vi.fn() }));

describe("AI credits (ADR-133)", () => {
  beforeEach(() => {
    vi.resetModules(); vi.resetAllMocks(); vi.stubEnv("WALLET_BILLING_ENABLED", "false");
    m.setting.mockResolvedValue({ aiCreditsEnabled: true }); m.tenant.mockResolvedValue({ aiCreditsPerMonth: 500, status: "ACTIVE" });
    m.rules.mockResolvedValue([{ action: "ai.chat_reply", cost: 50, isActive: true }, { action: "ai.other", cost: 20, isActive: true }]);
    m.wallet.mockResolvedValue({ status: "ACTIVE", billingMode: "PREPAID", balanceCredits: 49, creditLimit: 0 }); m.notify.mockResolvedValue(undefined);
    m.adjust.mockResolvedValue({ wallet: { lowBalanceThreshold: 100 }, transaction: { balanceAfterCredits: 80 } });
  });
  it("charges nothing while the switch is off", async () => {
    m.setting.mockResolvedValue(null);
    const b = await import("./billing.service");
    await b.assertCanAffordAi("t1", "ai_agent"); await b.debitAi("t1", { feature: "ai_agent", aiUsageId: "u1" });
    expect(m.adjust).not.toHaveBeenCalled();
  });
  it("adds the month's plan credits once, then refuses when the price is higher than the balance", async () => {
    const b = await import("./billing.service");
    await expect(b.assertCanAffordAi("t1", "ai_agent")).rejects.toThrow("Not enough AI credits");
    expect(m.adjust).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", walletType: "AI_CREDIT", direction: "CREDIT", amountCredits: 500, referenceType: "PlanAiCredits", referenceId: new Date().toISOString().slice(0, 7) }));
    await expect(b.assertCanAffordAi("t1", "sentiment")).resolves.toBeUndefined();
  });
  it("charges the rule's price to AI credits and warns once when the balance gets low", async () => {
    const b = await import("./billing.service");
    await b.debitAi("t1", { feature: "ai_agent", aiUsageId: "u1" });
    expect(m.adjust).toHaveBeenCalledWith(expect.objectContaining({ walletType: "AI_CREDIT", direction: "DEBIT", amountCredits: 50, referenceId: "u1", allowNegativeBalance: true }));
    expect(m.notify).toHaveBeenCalledOnce();
    m.adjust.mockResolvedValue({ wallet: { lowBalanceThreshold: 100 }, transaction: { balanceAfterCredits: 30 } });
    await b.debitAi("t1", { feature: "ai_agent", aiUsageId: "u2" });
    expect(m.notify).toHaveBeenCalledOnce();
  });
  it("never charges WhatsApp messages", async () => {
    const b = await import("./billing.service");
    await b.assertCanAffordMessage("t1"); await b.debitMessage("t1", "wamid.1");
    expect(m.adjust).not.toHaveBeenCalled();
  });
  it("treats a price of zero as free", async () => {
    m.rules.mockResolvedValue([{ action: "ai.assistant", cost: 0, isActive: true }]);
    const b = await import("./billing.service");
    await b.assertCanAffordAi("t1", "workspace_assistant"); await b.debitAi("t1", { feature: "workspace_assistant", aiUsageId: "u1" });
    expect(m.adjust).toHaveBeenCalledTimes(1);
  });
});
