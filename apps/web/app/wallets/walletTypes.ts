export interface TenantSummary {
  id: string;
  name: string;
  type: string;
  status: string;
  parentTenantId?: string | null;
}

export type WalletType = "WHATSAPP_USAGE" | "AI_CREDIT" | "PARTNER_CREDIT";

export interface Wallet {
  id: string;
  tenantId: string;
  type: WalletType;
  status: "ACTIVE" | "SUSPENDED";
  billingMode: "PREPAID" | "POSTPAID";
  balanceCredits: number;
  reservedCredits: number;
  creditLimit: number;
  lowBalanceThreshold: number;
  autoRechargeEnabled: boolean;
  autoRechargeAmountCredits?: number;
  autoRechargePaymentProvider?: "razorpay" | "stripe" | null;
  autoRechargePaymentMethodToken?: string | null;
  autoRechargePaymentMethodVerified?: boolean;
  autoRechargePaymentMethodNeedsVerification?: boolean;
  autoRechargeCustomerId?: string | null;
  autoRechargeBillingEmail?: string | null;
  autoRechargeBillingContact?: string | null;
  updatedAt: string;
}

export type AutoRechargeProvider = "razorpay" | "stripe" | "";

export interface WalletRow {
  tenant: TenantSummary;
  wallet: Wallet;
  wallets?: Wallet[];
}

export interface PageResult<T> {
  items: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export type WalletListResponse = PageResult<WalletRow>;

export interface WalletTransaction {
  id: string;
  type: string;
  direction: "CREDIT" | "DEBIT";
  amountCredits: number;
  balanceAfterCredits: number;
  reason: string;
  createdAt: string;
  actorUser?: { name: string; email: string } | null;
  counterpartyWallet?: {
    tenant: { id: string; name: string; type: string };
  } | null;
  wallet?: { id: string; type: WalletType } | null;
}
