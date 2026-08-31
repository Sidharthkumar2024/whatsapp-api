export type DiscountType = "PERCENTAGE" | "FIXED_AMOUNT";
export type CouponStatus = "ACTIVE" | "DISABLED";

export interface PartnerCoupon {
  id: string;
  name: string;
  code: string;
  usageType: "SINGLE_USE" | "MULTI_USE";
  discountType: DiscountType;
  discountValue: number;
  currency: string;
  minimumAmount: number;
  maxDiscountAmount: number | null;
  maxRedemptions: number | null;
  redeemedCount: number;
  status: CouponStatus;
  effectiveStatus: CouponStatus | "SCHEDULED" | "EXPIRED" | "EXHAUSTED";
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CouponList {
  items: PartnerCoupon[];
  total: number;
}

export interface DraftCoupon {
  name: string;
  code: string;
  usageType: "SINGLE_USE" | "MULTI_USE";
  discountType: DiscountType;
  discountValue: string;
  minimumAmount: string;
  maxDiscountAmount: string;
  maxRedemptions: string;
  startsAt: string;
  expiresAt: string;
}

export const EMPTY_DRAFT: DraftCoupon = {
  name: "",
  code: "",
  usageType: "MULTI_USE",
  discountType: "PERCENTAGE",
  discountValue: "",
  minimumAmount: "",
  maxDiscountAmount: "",
  maxRedemptions: "",
  startsAt: "",
  expiresAt: "",
};

export function minorFromDisplay(value: string): number {
  return Math.round(Number(value || 0) * 100);
}
