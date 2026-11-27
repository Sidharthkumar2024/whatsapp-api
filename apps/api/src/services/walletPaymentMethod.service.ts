import { createHash } from "node:crypto";

type WalletMethod = {
  id: string;
  tenantId: string;
  autoRechargePaymentProvider: string | null;
  autoRechargeCustomerId: string | null;
  autoRechargePaymentMethodToken: string | null;
};

export function walletPaymentMethodBinding(wallet: WalletMethod): string | null {
  const { id, tenantId, autoRechargePaymentProvider: provider, autoRechargeCustomerId: customer, autoRechargePaymentMethodToken: token } = wallet;
  if ((provider !== "stripe" && provider !== "razorpay") || !customer || !token) return null;
  return createHash("sha256").update(JSON.stringify([tenantId, id, provider, customer, token])).digest("hex");
}

export function hasVerifiedWalletPaymentMethod(wallet: WalletMethod & { autoRechargePaymentMethodBinding?: string | null }): boolean {
  return Boolean(wallet.autoRechargePaymentMethodBinding && wallet.autoRechargePaymentMethodBinding === walletPaymentMethodBinding(wallet));
}

export function customerWalletView<T extends WalletMethod & { autoRechargePaymentMethodBinding?: string | null }>(wallet: T) {
  const { autoRechargePaymentMethodBinding, autoRechargePaymentMethodToken, ...visible } = wallet;
  const verified = hasVerifiedWalletPaymentMethod(wallet);
  return {
    ...visible,
    autoRechargePaymentMethodToken: null,
    autoRechargePaymentMethodVerified: verified,
    autoRechargePaymentMethodNeedsVerification: Boolean(autoRechargePaymentMethodToken && !verified),
  };
}
