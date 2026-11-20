import { beforeEach, describe, expect, it, vi } from "vitest";

const { prisma, loadCredentials, checkOrder } = vi.hoisted(() => ({
  prisma: { customerPlanCheckout: { findUnique: vi.fn() }, $transaction: vi.fn() },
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

import { handlePaidCustomerPlanSwiftUpiOrder } from "./customerPlanCheckout.service";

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
