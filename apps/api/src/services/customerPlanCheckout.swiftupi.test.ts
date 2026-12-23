import { beforeEach, describe, expect, it, vi } from "vitest";

const { prisma, loadCredentials, checkOrder } = vi.hoisted(() => ({
  prisma: { customerPlanCheckout: { findUnique: vi.fn(), findFirst: vi.fn() }, $transaction: vi.fn() },
  loadCredentials: vi.fn(),
  checkOrder: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma }));
vi.mock("./platformSwiftUpiSettings.service", () => ({ loadPlatformSwiftUpiCredentials: loadCredentials }));
vi.mock("./partnerMerchantClient", () => ({ checkMerchantIntent: checkOrder }));
vi.mock("./invoice.service", () => ({ createInvoiceForPlanCheckout: vi.fn() }));
vi.mock("./subscriptionLifecycle.service", () => ({ queueSubscriptionLifecycleEmail: vi.fn() }));
vi.mock("./audit.service", () => ({ logAudit: vi.fn() }));
vi.mock("./platformSettings.service", () => ({ getWebUrl: vi.fn() }));

import { beginCustomerPlanCheckout, getCustomerPlanCheckout, handlePaidCustomerPlanSwiftUpiOrder } from "./customerPlanCheckout.service";
import { CUSTOMER_ANNUAL_PRICE_REVISION } from "./customerCatalogRevision";

const referenceId = "c" + "a".repeat(24);
const orderId = "ORD123";
const credentialId = "c" + "b".repeat(24);
const credentials = { gateway: "SWIFTUPI", mode: "live" };
const checkout = {
  id: referenceId, gateway: "SWIFTUPI", gatewayCredentialId: credentialId,
  gatewayLinkId: orderId, status: "PENDING", amountInPaisa: 399900, currency: "INR",
};
const providerOrder = {
  id: orderId, reference: referenceId, amountInPaisa: 399900, currency: "INR",
  paid: true, failed: false, live: true, paymentUrl: null,
};

describe("platform SwiftUPI confirmation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prisma.customerPlanCheckout.findUnique.mockResolvedValue(checkout);
    loadCredentials.mockResolvedValue({ credentialId, value: credentials });
    checkOrder.mockResolvedValue(providerOrder);
  });

  it("requires the exact credential version attached to the checkout", async () => {
    await expect(handlePaidCustomerPlanSwiftUpiOrder(referenceId, orderId, "different-credential")).resolves.toBe(false);
    expect(loadCredentials).not.toHaveBeenCalled();
    expect(checkOrder).not.toHaveBeenCalled();
  });

  it.each([
    { paid: false },
    { reference: "different-checkout" },
    { id: "different-order" },
    { amountInPaisa: 399899 },
    { currency: "USD" },
    { live: false },
  ])("rejects a provider response inconsistent with the checkout (%j)", async change => {
    checkOrder.mockResolvedValue({ ...providerOrder, ...change });
    await expect(handlePaidCustomerPlanSwiftUpiOrder(referenceId, orderId, credentialId)).rejects.toThrow("checkout is temporarily unavailable");
    expect(loadCredentials).toHaveBeenCalledWith({ credentialId });
    expect(checkOrder).toHaveBeenCalledWith(credentials, orderId);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("accepts a duplicate event for the settled order without writing twice", async () => {
    prisma.customerPlanCheckout.findUnique.mockResolvedValue({ ...checkout, status: "PAID" });
    await expect(handlePaidCustomerPlanSwiftUpiOrder(referenceId, orderId, credentialId)).resolves.toBe(true);
    expect(checkOrder).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("customer plan checkout pricing changes", () => {
  const input = {
    tenantId: "direct", userId: "customer", planId: "solo", expectedAmountInPaisa: 399900,
    idempotencyKey: "quote-key", gateway: "SWIFTUPI" as const,
  };

  function configureTransaction(prior: typeof checkout & { planId: string } | null) {
    const tx = {
      $executeRaw: vi.fn(),
      tenant: { findUnique: vi.fn().mockResolvedValue({ type: "DIRECT", status: "ACTIVE", parentTenantId: null }) },
      plan: {
        findUnique: vi.fn().mockResolvedValue({ id: "solo", name: "SOLO", billingCycle: "annual", priceInPaisa: 399900 }),
        findMany: vi.fn().mockResolvedValue([{ id: "solo", name: "SOLO", billingCycle: "annual" }]),
      },
      subscription: { findFirst: vi.fn().mockResolvedValue(null) },
      customerPlanCheckout: {
        findUnique: vi.fn().mockResolvedValue(prior), findFirst: vi.fn().mockResolvedValue(null), create: vi.fn(),
      },
      platformSetting: { findUnique: vi.fn().mockResolvedValue({ customerPlanCheckoutTaxBps: 1800 }) },
    };
    prisma.$transaction.mockImplementation(callback => callback(tx));
    return tx;
  }

  beforeEach(() => {
    vi.resetAllMocks();
    loadCredentials.mockResolvedValue({ credentialId, value: credentials });
  });

  it("requires the customer to approve a changed total before creating a new order", async () => {
    const tx = configureTransaction(null);
    await expect(beginCustomerPlanCheckout(input)).rejects.toThrow("The plan total has changed");
    expect(tx.customerPlanCheckout.create).not.toHaveBeenCalled();
  });

  it("keeps an idempotent checkout tied to its previously approved amount", async () => {
    const tx = configureTransaction({ ...checkout, planId: "solo", status: "PAID" });
    await expect(beginCustomerPlanCheckout(input)).resolves.toMatchObject({ status: "PAID", amountInPaisa: input.expectedAmountInPaisa });
    expect(tx.platformSetting.findUnique).not.toHaveBeenCalled();
    expect(tx.plan.findMany).not.toHaveBeenCalled();
    expect(tx.customerPlanCheckout.create).not.toHaveBeenCalled();
  });

  it("rejects a new checkout for a retired price after complete catalog publication", async () => {
    const tx = configureTransaction(null);
    tx.plan.findMany.mockResolvedValue([
      { id: "solo", name: "SOLO", billingCycle: "annual" },
      ...Object.entries(CUSTOMER_ANNUAL_PRICE_REVISION).map(([name, value]) => ({ id: value.id, name, billingCycle: "annual" })),
    ]);
    await expect(beginCustomerPlanCheckout(input)).rejects.toThrow("plan catalog changed");
    expect(tx.customerPlanCheckout.create).not.toHaveBeenCalled();
    expect(tx.platformSetting.findUnique).not.toHaveBeenCalled();
  });

  it("rejects starting direct checkout for a workspace managed by a reseller", async () => {
    const tx = configureTransaction(null);
    tx.tenant.findUnique.mockResolvedValue({ type: "BUSINESS", status: "ACTIVE", parentTenantId: "reseller" });
    await expect(beginCustomerPlanCheckout(input)).rejects.toMatchObject({ statusCode: 403 });
    expect(tx.customerPlanCheckout.create).not.toHaveBeenCalled();
  });

  it("hides any pending direct payment link after a workspace becomes reseller-managed", async () => {
    prisma.customerPlanCheckout.findFirst.mockResolvedValue({
      ...checkout, expiresAt: new Date(Date.now() + 60_000), paymentUrl: "https://app.swiftupi.com/pay/order",
      tenant: { type: "BUSINESS", status: "ACTIVE", parentTenantId: "reseller" },
    });
    await expect(getCustomerPlanCheckout("managed", referenceId)).resolves.toMatchObject({ status: "PENDING", paymentUrl: null });
    expect(checkOrder).not.toHaveBeenCalled();
  });
});
