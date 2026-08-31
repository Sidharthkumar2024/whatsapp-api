import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

export type CouponDiscountType = "PERCENTAGE" | "FIXED_AMOUNT";
export type CouponUsageType = "SINGLE_USE" | "MULTI_USE";
export type CouponStatus = "ACTIVE" | "DISABLED";

export interface PartnerCouponInput {
  name: string;
  code: string;
  usageType: CouponUsageType;
  discountType: CouponDiscountType;
  discountValue: number;
  currency: string;
  minimumAmount?: number;
  maxDiscountAmount?: number | null;
  maxRedemptions?: number | null;
  status?: CouponStatus;
  startsAt?: Date | null;
  expiresAt?: Date | null;
}

export interface PartnerCouponUpdate extends Partial<PartnerCouponInput> {}

export interface CouponForQuote {
  id: string;
  code: string;
  status: string;
  discountType: string;
  discountValue: number;
  currency: string;
  minimumAmount: number;
  maxDiscountAmount: number | null;
  maxRedemptions: number | null;
  redeemedCount: number;
  startsAt: Date | null;
  expiresAt: Date | null;
}

export interface CustomerCouponQuote {
  couponId: string;
  partnerTenantId: string;
  customerTenantId: string;
  code: string;
  usageType: CouponUsageType;
  currency: string;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
}

type CouponDbClient = Pick<
  Prisma.TransactionClient,
  "tenant" | "partnerCoupon" | "partnerCouponRedemption"
>;

export function normalizeCouponCode(value: string): string {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Coupon code must be 3-32 characters using letters, numbers, _ or -.",
    );
  }
  return code;
}

function validateCouponValues(input: PartnerCouponUpdate): void {
  if (
    input.discountType === "PERCENTAGE" &&
    input.discountValue !== undefined &&
    (input.discountValue < 1 || input.discountValue > 100)
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Percentage must be between 1 and 100.",
    );
  }
  if (input.discountValue !== undefined && input.discountValue < 1) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Discount must be greater than zero.",
    );
  }
  if (input.startsAt && input.expiresAt && input.expiresAt <= input.startsAt) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Expiry must be after the start date.",
    );
  }
}

export function effectiveCouponStatus(
  coupon: Pick<
    CouponForQuote,
    "status" | "startsAt" | "expiresAt" | "maxRedemptions" | "redeemedCount"
  >,
  now = new Date(),
): CouponStatus | "SCHEDULED" | "EXPIRED" | "EXHAUSTED" {
  if (coupon.status !== "ACTIVE") return "DISABLED";
  if (coupon.startsAt && coupon.startsAt > now) return "SCHEDULED";
  if (coupon.expiresAt && coupon.expiresAt <= now) return "EXPIRED";
  if (
    coupon.maxRedemptions !== null &&
    coupon.redeemedCount >= coupon.maxRedemptions
  ) {
    return "EXHAUSTED";
  }
  return "ACTIVE";
}

export function computeCouponQuote(
  coupon: CouponForQuote,
  amountInMinor: number,
  currency: string,
  now = new Date(),
) {
  const effectiveStatus = effectiveCouponStatus(coupon, now);
  if (effectiveStatus !== "ACTIVE") {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Coupon is ${effectiveStatus.toLowerCase()}.`,
    );
  }
  if (currency.toUpperCase() !== coupon.currency.toUpperCase()) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Coupon currency does not match the order.",
    );
  }
  if (amountInMinor < coupon.minimumAmount) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Order does not meet the coupon minimum.",
    );
  }

  const rawDiscount =
    coupon.discountType === "PERCENTAGE"
      ? Math.floor((amountInMinor * coupon.discountValue) / 100)
      : coupon.discountValue;
  const cappedDiscount =
    coupon.maxDiscountAmount === null
      ? rawDiscount
      : Math.min(rawDiscount, coupon.maxDiscountAmount);
  const discountAmount = Math.min(amountInMinor, Math.max(0, cappedDiscount));

  return {
    couponId: coupon.id,
    code: coupon.code,
    currency: coupon.currency,
    originalAmount: amountInMinor,
    discountAmount,
    finalAmount: amountInMinor - discountAmount,
  };
}

function withEffectiveStatus<T extends CouponForQuote>(coupon: T) {
  return { ...coupon, effectiveStatus: effectiveCouponStatus(coupon) };
}

export async function listPartnerCoupons(args: {
  tenantId: string;
  status?: CouponStatus;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  const where: Prisma.PartnerCouponWhereInput = {
    tenantId: args.tenantId,
    ...(args.status ? { status: args.status } : {}),
    ...(args.search
      ? {
          OR: [
            { name: { contains: args.search, mode: "insensitive" } },
            { code: { contains: args.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.partnerCoupon.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: Math.min(args.limit ?? 50, 100),
      skip: Math.max(args.offset ?? 0, 0),
    }),
    prisma.partnerCoupon.count({ where }),
  ]);
  return { items: items.map(withEffectiveStatus), total };
}

export async function createPartnerCoupon(args: {
  tenantId: string;
  createdByUserId: string;
  input: PartnerCouponInput;
}) {
  validateCouponValues(args.input);
  try {
    const coupon = await prisma.partnerCoupon.create({
      data: {
        ...args.input,
        tenantId: args.tenantId,
        createdByUserId: args.createdByUserId,
        name: args.input.name.trim(),
        code: normalizeCouponCode(args.input.code),
        currency: args.input.currency.trim().toUpperCase(),
        minimumAmount: args.input.minimumAmount ?? 0,
      },
    });
    return withEffectiveStatus(coupon);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "A coupon with this code already exists.",
      );
    }
    throw error;
  }
}

export async function updatePartnerCoupon(args: {
  tenantId: string;
  couponId: string;
  input: PartnerCouponUpdate;
}) {
  const current = await prisma.partnerCoupon.findFirst({
    where: { id: args.couponId, tenantId: args.tenantId },
  });
  if (!current)
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Coupon not found.");
  validateCouponValues({
    discountType: (args.input.discountType ??
      current.discountType) as CouponDiscountType,
    discountValue: args.input.discountValue ?? current.discountValue,
    startsAt:
      args.input.startsAt === undefined
        ? current.startsAt
        : args.input.startsAt,
    expiresAt:
      args.input.expiresAt === undefined
        ? current.expiresAt
        : args.input.expiresAt,
  });

  const data: Prisma.PartnerCouponUpdateManyMutationInput = {
    ...args.input,
    ...(args.input.name !== undefined ? { name: args.input.name.trim() } : {}),
    ...(args.input.code !== undefined
      ? { code: normalizeCouponCode(args.input.code) }
      : {}),
    ...(args.input.currency !== undefined
      ? { currency: args.input.currency.trim().toUpperCase() }
      : {}),
  };
  try {
    await prisma.partnerCoupon.updateMany({
      where: { id: args.couponId, tenantId: args.tenantId },
      data,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "A coupon with this code already exists.",
      );
    }
    throw error;
  }
  const updated = await prisma.partnerCoupon.findFirstOrThrow({
    where: { id: args.couponId, tenantId: args.tenantId },
  });
  return withEffectiveStatus(updated);
}

export async function deletePartnerCoupon(tenantId: string, couponId: string) {
  const result = await prisma.partnerCoupon.deleteMany({
    where: { id: couponId, tenantId },
  });
  if (result.count === 0)
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Coupon not found.");
}

export async function quotePartnerCoupon(args: {
  tenantId: string;
  code: string;
  amountInMinor: number;
  currency: string;
}) {
  const coupon = await prisma.partnerCoupon.findFirst({
    where: { tenantId: args.tenantId, code: normalizeCouponCode(args.code) },
  });
  if (!coupon)
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Coupon not found.");
  return computeCouponQuote(coupon, args.amountInMinor, args.currency);
}

async function resolveCustomerCoupon(
  db: CouponDbClient,
  args: {
    customerTenantId: string;
    code: string;
    amountInMinor: number;
    currency: string;
  },
): Promise<CustomerCouponQuote> {
  const tenant = await db.tenant.findUnique({
    where: { id: args.customerTenantId },
    select: { parentTenantId: true },
  });
  if (!tenant) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer tenant not found.");
  }
  if (!tenant.parentTenantId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Coupons are available only through a partner-managed account.",
    );
  }

  const coupon = await db.partnerCoupon.findFirst({
    where: {
      tenantId: tenant.parentTenantId,
      code: normalizeCouponCode(args.code),
    },
  });
  if (!coupon) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Coupon not found.");
  }

  // PENDING reservations count toward capacity. redeemedCount alone cannot
  // protect a limited coupon while several hosted checkouts are open.
  if (coupon.maxRedemptions !== null) {
    const reservedOrRedeemed = await db.partnerCouponRedemption.count({
      where: { couponId: coupon.id, status: { in: ["PENDING", "REDEEMED"] } },
    });
    if (reservedOrRedeemed >= coupon.maxRedemptions) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Coupon is exhausted.");
    }
  }

  if (coupon.usageType === "SINGLE_USE") {
    const prior = await db.partnerCouponRedemption.findFirst({
      where: {
        couponId: coupon.id,
        customerTenantId: args.customerTenantId,
        status: { in: ["PENDING", "REDEEMED"] },
      },
      select: { id: true },
    });
    if (prior) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "This coupon has already been used by your account.",
      );
    }
  }

  const quote = computeCouponQuote(coupon, args.amountInMinor, args.currency);
  if (quote.finalAmount < 100) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Coupon must leave at least 1.00 payable for gateway checkout.",
    );
  }
  return {
    ...quote,
    partnerTenantId: tenant.parentTenantId,
    customerTenantId: args.customerTenantId,
    usageType: coupon.usageType as CouponUsageType,
  };
}

/** Customer-facing preview. The partner is always derived from the tenant
 * hierarchy; callers cannot quote another partner's coupon by supplying an id. */
export async function quoteCustomerCoupon(args: {
  customerTenantId: string;
  code: string;
  amountInMinor: number;
  currency: string;
}) {
  return resolveCustomerCoupon(prisma, args);
}

/** Called inside the PaymentOrder SERIALIZABLE transaction. Re-resolving the
 * quote here closes the race between a UI preview and actual checkout. */
export async function reserveCustomerCoupon(
  tx: Prisma.TransactionClient,
  args: {
    paymentOrderId: string;
    customerTenantId: string;
    code: string;
    amountInMinor: number;
    currency: string;
  },
) {
  const quote = await resolveCustomerCoupon(tx, args);
  await tx.partnerCouponRedemption.create({
    data: {
      couponId: quote.couponId,
      partnerTenantId: quote.partnerTenantId,
      customerTenantId: quote.customerTenantId,
      paymentOrderId: args.paymentOrderId,
      code: quote.code,
      usageType: quote.usageType,
      originalAmount: quote.originalAmount,
      discountAmount: quote.discountAmount,
      finalAmount: quote.finalAmount,
      currency: quote.currency,
    },
  });
  return quote;
}

/** Verified capture consumes the reservation exactly once. */
export async function redeemCouponForPaymentOrder(paymentOrderId: string) {
  return prisma.$transaction(
    async (tx) => {
      const redemption = await tx.partnerCouponRedemption.findUnique({
        where: { paymentOrderId },
      });
      if (!redemption || redemption.status === "REDEEMED") return redemption;
      if (redemption.status === "RELEASED") {
        throw new ApiError(
          ErrorCodes.CONFLICT,
          409,
          "Coupon reservation was released before payment capture.",
        );
      }
      const changed = await tx.partnerCouponRedemption.updateMany({
        where: { id: redemption.id, status: "PENDING" },
        data: { status: "REDEEMED", redeemedAt: new Date() },
      });
      if (changed.count === 1) {
        // Soft reference: an operator may have deleted the coupon after the
        // checkout opened. The payment still honours its immutable snapshot.
        await tx.partnerCoupon.updateMany({
          where: { id: redemption.couponId },
          data: { redeemedCount: { increment: 1 } },
        });
      }
      return tx.partnerCouponRedemption.findUnique({
        where: { id: redemption.id },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/** Failed/expired/cancelled checkout frees capacity but never decrements a
 * completed redemption. Safe to call repeatedly. */
export async function releaseCouponForPaymentOrder(
  paymentOrderId: string,
  reason: string,
) {
  return prisma.partnerCouponRedemption.updateMany({
    where: { paymentOrderId, status: "PENDING" },
    data: {
      status: "RELEASED",
      releasedAt: new Date(),
      releaseReason: reason.slice(0, 250),
    },
  });
}
