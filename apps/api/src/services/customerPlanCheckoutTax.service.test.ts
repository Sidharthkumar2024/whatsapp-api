import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ find: vi.fn(), save: vi.fn(), transaction: vi.fn(), audit: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { platformSetting: { findUnique: m.find, upsert: m.save }, $transaction: m.transaction } }));
vi.mock("./audit.service", () => ({ logAudit: m.audit }));
import { getCustomerPlanCheckoutTax, setCustomerPlanCheckoutTax } from "./customerPlanCheckoutTax.service";
beforeEach(async () => {
  vi.resetAllMocks(); vi.stubEnv("CUSTOMER_PLAN_CHECKOUT_TAX_BPS", undefined); m.find.mockResolvedValue(null);
  const { prisma } = await import("@nexaflow/db"); m.transaction.mockImplementation(work => work(prisma));
});
afterEach(() => vi.unstubAllEnvs());

describe("configured customer software checkout tax", () => {
  it("leaves an unset rate unavailable and preserves an explicit zero over deployment defaults", async () => {
    expect(await getCustomerPlanCheckoutTax()).toEqual({ taxBps: null, source: "unset" });
    vi.stubEnv("CUSTOMER_PLAN_CHECKOUT_TAX_BPS", "1800");
    expect(await getCustomerPlanCheckoutTax()).toEqual({ taxBps: 1800, source: "deployment" });
    m.find.mockResolvedValue({ customerPlanCheckoutTaxBps: 0 });
    expect(await getCustomerPlanCheckoutTax()).toEqual({ taxBps: 0, source: "saved" });
  });
  it.each(["garbage", "-1", "10001", "1.8"])("does not invent a rate for malformed deployment value %s", async value => {
    vi.stubEnv("CUSTOMER_PLAN_CHECKOUT_TAX_BPS", value);
    expect(await getCustomerPlanCheckoutTax()).toEqual({ taxBps: null, source: "unset" });
  });
  it("rejects invalid saved data and writes the chosen setting with its audit in one transaction", async () => {
    m.find.mockResolvedValue({ customerPlanCheckoutTaxBps: 10001 }); await expect(getCustomerPlanCheckoutTax()).rejects.toThrow();
    expect(await setCustomerPlanCheckoutTax({ taxBps: 0 }, { userId: "finance" })).toEqual({ taxBps: 0, source: "saved" });
    expect(m.save).toHaveBeenCalledWith({ where: { id: "platform" }, create: { id: "platform", customerPlanCheckoutTaxBps: 0 }, update: { customerPlanCheckoutTaxBps: 0 }, select: { id: true } });
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: null, userId: "finance", resource: "CustomerPlanCheckoutTax", newValues: { taxBps: 0 } }), expect.anything());
  });
});
