export type RechargeGateway = "RAZORPAY" | "STRIPE";

export type RechargePaymentMethod =
  "UPI" | "NETBANKING" | "CARD" | "WALLET" | "INTERNATIONAL_CARD";

export interface RechargeMethodOption {
  key: RechargePaymentMethod;
  label: string;
  description: string;
  gateway: RechargeGateway;
  recommended?: boolean;
}

export const RECHARGE_METHODS: RechargeMethodOption[] = [
  {
    key: "UPI",
    label: "UPI",
    description: "Fast India payments",
    gateway: "RAZORPAY",
    recommended: true,
  },
  {
    key: "NETBANKING",
    label: "Net banking",
    description: "Secure bank checkout",
    gateway: "RAZORPAY",
  },
  {
    key: "CARD",
    label: "Credit / debit card",
    description: "Domestic card payment",
    gateway: "RAZORPAY",
  },
  {
    key: "WALLET",
    label: "Payment wallet",
    description: "Supported India wallets",
    gateway: "RAZORPAY",
  },
  {
    key: "INTERNATIONAL_CARD",
    label: "International card",
    description: "USD checkout via Stripe",
    gateway: "STRIPE",
  },
];

const INR_PRESETS = [500, 1000, 2000, 5000] as const;
const USD_PRESETS = [10, 25, 50, 100] as const;

export function gatewayForRechargeMethod(
  method: RechargePaymentMethod,
): RechargeGateway {
  return (
    RECHARGE_METHODS.find((option) => option.key === method)?.gateway ??
    "RAZORPAY"
  );
}

export function rechargePresetsForGateway(
  gateway: RechargeGateway,
): readonly number[] {
  return gateway === "STRIPE" ? USD_PRESETS : INR_PRESETS;
}

export interface RechargeBreakdown {
  walletCredit: number;
  discount: number;
  platformFee: number;
  payableNow: number;
}

/**
 * NexaFlow does not add a platform surcharge to wallet top-ups. Gateway fees,
 * if a provider applies any, are disclosed by its hosted checkout before the
 * customer confirms payment. Keeping this pure helper explicit prevents the
 * UI from inventing tax or fee amounts that the server is not charging.
 */
export function buildRechargeBreakdown(
  amount: number,
  discount: number = 0,
): RechargeBreakdown {
  const validAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const validDiscount =
    Number.isFinite(discount) && discount > 0
      ? Math.min(discount, validAmount)
      : 0;
  return {
    walletCredit: validAmount,
    discount: validDiscount,
    platformFee: 0,
    payableNow: validAmount - validDiscount,
  };
}
