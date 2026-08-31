import { describe, expect, it, vi } from "vitest";
import type { Prisma } from "@nexaflow/db";
import { reserveCustomerCoupon } from "./partnerCoupon.service";

function coupon(overrides: Record<string, unknown> = {}) {
  return {
    id: "coupon_1",
    tenantId: "partner_1",
    name: "Launch offer",
    code: "LAUNCH20",
    usageType: "MULTI_USE",
    discountType: "PERCENTAGE",
    discountValue: 20,
    currency: "INR",
    minimumAmount: 0,
    maxDiscountAmount: null,
    maxRedemptions: 10,
    redeemedCount: 0,
    status: "ACTIVE",
    startsAt: null,
    expiresAt: null,
    createdByUserId: "user_1",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function transactionClient(args?: {
  coupon?: ReturnType<typeof coupon>;
  activeReservations?: number;
  priorCustomerUse?: boolean;
}) {
  const create = vi.fn(async ({ data }: { data: unknown }) => data);
  const client = {
    tenant: {
      findUnique: vi.fn(async () => ({ parentTenantId: "partner_1" })),
    },
    partnerCoupon: {
      findFirst: vi.fn(async () => args?.coupon ?? coupon()),
    },
    partnerCouponRedemption: {
      count: vi.fn(async () => args?.activeReservations ?? 0),
      findFirst: vi.fn(async () =>
        args?.priorCustomerUse ? { id: "redemption_old" } : null,
      ),
      create,
    },
  };
  return {
    tx: client as unknown as Prisma.TransactionClient,
    create,
  };
}

describe("coupon checkout reservation", () => {
  it("derives the partner, snapshots the quote and reserves capacity", async () => {
    const { tx, create } = transactionClient();
    const quote = await reserveCustomerCoupon(tx, {
      paymentOrderId: "order_1",
      customerTenantId: "customer_1",
      code: " launch20 ",
      amountInMinor: 10_000,
      currency: "INR",
    });

    expect(quote).toMatchObject({
      partnerTenantId: "partner_1",
      customerTenantId: "customer_1",
      originalAmount: 10_000,
      discountAmount: 2_000,
      finalAmount: 8_000,
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        paymentOrderId: "order_1",
        code: "LAUNCH20",
        finalAmount: 8_000,
      }),
    });
  });

  it("counts pending reservations when enforcing max redemptions", async () => {
    const { tx, create } = transactionClient({
      coupon: coupon({ maxRedemptions: 1 }),
      activeReservations: 1,
    });
    await expect(
      reserveCustomerCoupon(tx, {
        paymentOrderId: "order_2",
        customerTenantId: "customer_2",
        code: "LAUNCH20",
        amountInMinor: 10_000,
        currency: "INR",
      }),
    ).rejects.toThrow(/exhausted/i);
    expect(create).not.toHaveBeenCalled();
  });

  it("prevents a second active SINGLE_USE reservation for one customer", async () => {
    const { tx, create } = transactionClient({
      coupon: coupon({ usageType: "SINGLE_USE" }),
      priorCustomerUse: true,
    });
    await expect(
      reserveCustomerCoupon(tx, {
        paymentOrderId: "order_3",
        customerTenantId: "customer_1",
        code: "LAUNCH20",
        amountInMinor: 10_000,
        currency: "INR",
      }),
    ).rejects.toThrow(/already been used/i);
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects discounts that leave no gateway-payable minimum", async () => {
    const { tx, create } = transactionClient({
      coupon: coupon({
        discountType: "FIXED_AMOUNT",
        discountValue: 10_000,
        maxRedemptions: null,
      }),
    });
    await expect(
      reserveCustomerCoupon(tx, {
        paymentOrderId: "order_4",
        customerTenantId: "customer_1",
        code: "LAUNCH20",
        amountInMinor: 10_000,
        currency: "INR",
      }),
    ).rejects.toThrow(/at least 1\.00 payable/i);
    expect(create).not.toHaveBeenCalled();
  });
});
