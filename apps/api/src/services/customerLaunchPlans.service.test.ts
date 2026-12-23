import type { Prisma } from "@nexaflow/db";
import { describe, expect, it, vi } from "vitest";
import { publishCustomerLaunchPlans } from "./customerLaunchPlans.service";
import { CUSTOMER_ANNUAL_PRICE_REVISION } from "./customerCatalogRevision";

const free = {
  id: "free",
  name: "STARTER",
  displayName: "Free Forever",
  billingCycle: "monthly",
  priceInPaisa: 0,
  connectedNumberLimit: 1 as number | null,
  _count: { subscriptions: 0, planCheckouts: 0, partnerRetailPrices: 0, partnerRetailCheckouts: 0 },
};
const oldGrowth = {
  ...free,
  id: "growth",
  name: "GROWTH",
  displayName: "Growth",
  billingCycle: "annual",
  priceInPaisa: 399_900,
  connectedNumberLimit: 3,
};
const oldPro = {
  ...oldGrowth,
  id: "pro",
  name: "PRO",
  displayName: "Pro",
  priceInPaisa: 699_900,
  connectedNumberLimit: 10,
};
const oldSolo = {
  ...oldGrowth,
  id: "solo",
  name: "SOLO",
  displayName: "Solo",
  priceInPaisa: 279_900,
  connectedNumberLimit: 1,
};
const solo = { ...oldSolo, priceInPaisa: 499_900 };
const growth = { ...oldGrowth, priceInPaisa: 699_900, connectedNumberLimit: 5 };
const pro = { ...oldPro, priceInPaisa: 849_900 };

function transaction(plans: Array<typeof free>) {
  const tx = {
    $executeRaw: vi.fn(),
    plan: {
      findMany: vi.fn().mockResolvedValue(plans),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn().mockResolvedValue({ id: "new-plan" }),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
  };
  return { tx, publish: () => publishCustomerLaunchPlans(tx as unknown as Prisma.TransactionClient, "owner") };
}

describe("publishing the customer launch catalog", () => {
  it("creates the one-, five- and ten-number annual paid tiers and audits each", async () => {
    const { tx, publish } = transaction([free]);
    await publish();
    expect(tx.plan.updateMany).not.toHaveBeenCalled();
    expect(tx.plan.create).toHaveBeenCalledTimes(4);
    expect(tx.plan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ name: "SOLO", priceInPaisa: 499_900, billingCycle: "annual", connectedNumberLimit: 1, agentLimit: 1, chatbotEnabled: true, apiAccessEnabled: true }),
    }));
    expect(tx.plan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ name: "GROWTH", priceInPaisa: 699_900, billingCycle: "annual", connectedNumberLimit: 5 }),
    }));
    expect(tx.plan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ name: "PRO", priceInPaisa: 849_900, billingCycle: "annual", connectedNumberLimit: 10, agentLimit: 6 }),
    }));
    expect(tx.plan.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ name: "PRO_PLUS", priceInPaisa: 1_500_000, billingCycle: "annual", connectedNumberLimit: 10, agentLimit: 12 }),
    }));
    expect(tx.auditLog.create).toHaveBeenCalledTimes(4);
  });

  it("updates the recognized earlier terms in place with a subscription guard and audits old and new terms", async () => {
    const { tx, publish } = transaction([free, oldSolo, oldGrowth, oldPro]);
    await publish();
    expect(tx.plan.create).not.toHaveBeenCalled();
    expect(tx.plan.updateMany).toHaveBeenCalledTimes(3);
    expect(tx.plan.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: "growth", subscriptions: { none: {} } }),
      data: { priceInPaisa: 699_900, connectedNumberLimit: 5 },
    }));
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "UPDATE",
        resourceId: "pro",
        oldValues: JSON.stringify({ priceInPaisa: 699_900, connectedNumberLimit: 10 }),
        newValues: JSON.stringify({ priceInPaisa: 849_900, connectedNumberLimit: 10 }),
      }),
    });
  });

  it("leaves exact terms alone even when all plans are subscribed", async () => {
    const subscriptions = { ...free._count, subscriptions: 3 };
    const { tx, publish } = transaction([
      { ...free, _count: subscriptions },
      { ...solo, _count: subscriptions },
      { ...growth, _count: subscriptions },
      { ...pro, _count: subscriptions },
    ]);
    await publish();
    expect(tx.plan.updateMany).not.toHaveBeenCalled();
    expect(tx.plan.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    { existing: { ...oldGrowth, connectedNumberLimit: 5, _count: { ...free._count, subscriptions: 1 } }, error: "linked subscriptions" },
    { existing: { ...oldPro, _count: { ...free._count, subscriptions: 1 } }, error: "linked subscriptions" },
    { existing: { ...oldPro, priceInPaisa: 599_900 }, error: "customized catalog terms" },
    { existing: { ...oldPro, billingCycle: "monthly" }, error: "customized catalog terms" },
  ])("rejects existing $error before writing the catalog", async ({ existing, error }) => {
    const { tx, publish } = transaction([free, existing]);
    await expect(publish()).rejects.toThrow(error);
    expect(tx.plan.updateMany).not.toHaveBeenCalled();
    expect(tx.plan.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("does not add a cap to a subscribed, previously uncapped Free plan", async () => {
    const { tx, publish } = transaction([{ ...free, connectedNumberLimit: null, _count: { ...free._count, subscriptions: 1 } }]);
    await expect(publish()).rejects.toThrow("Free Forever has linked subscriptions");
    expect(tx.plan.updateMany).not.toHaveBeenCalled();
    expect(tx.plan.create).not.toHaveBeenCalled();
  });

  it("rejects the publish if the guarded write no longer matches", async () => {
    const { tx, publish } = transaction([free, oldGrowth]);
    tx.plan.updateMany.mockResolvedValue({ count: 0 });
    await expect(publish()).rejects.toThrow("Growth changed during publishing");
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    expect(tx.plan.create).not.toHaveBeenCalled();
  });

  it.each(["planCheckouts", "partnerRetailPrices", "partnerRetailCheckouts"] as const)("retains historical rows referenced by %s", async relation => {
    const source = { ...oldSolo, priceInPaisa: 399_900, _count: { ...free._count, [relation]: 1 } };
    const { tx, publish } = transaction([free, source]);
    await expect(publish()).rejects.toThrow("linked billing records");
    expect(tx.plan.updateMany).not.toHaveBeenCalled();
    expect(tx.plan.create).not.toHaveBeenCalled();
  });

  it("recognizes a complete additive revision without rewriting subscribed historical rows", async () => {
    const retained = { ...free._count, subscriptions: 3, planCheckouts: 5 };
    const { tx, publish } = transaction([
      free, { ...oldSolo, priceInPaisa: 399_900, _count: retained },
      { ...oldGrowth, priceInPaisa: 599_900, connectedNumberLimit: 5, _count: retained },
      { ...oldPro, priceInPaisa: 749_900, _count: retained },
      { ...solo, id: CUSTOMER_ANNUAL_PRICE_REVISION.SOLO.id },
      { ...growth, id: CUSTOMER_ANNUAL_PRICE_REVISION.GROWTH.id },
      { ...pro, id: CUSTOMER_ANNUAL_PRICE_REVISION.PRO.id },
    ]);
    await publish();
    expect(tx.plan.updateMany).not.toHaveBeenCalled(); expect(tx.plan.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});
