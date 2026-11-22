import { ApiError, ErrorCodes } from "@nexaflow/shared";

export const firstTermPaymentSelect = {
  partnerFirstTermPaymentRequired: true,
  partnerTierPaidUntil: true,
} as const;

type FirstTermPayment = {
  partnerFirstTermPaymentRequired: boolean;
  partnerTierPaidUntil: Date | null;
};

export const firstTermPaymentRequired = (partner: FirstTermPayment) =>
  partner.partnerFirstTermPaymentRequired && !partner.partnerTierPaidUntil;

export const FIRST_TERM_PAYMENT_MESSAGE = "Pay your first White-label term from Partner plan to unlock this feature.";

export function assertPartnerFirstTermPaid(partner: FirstTermPayment) {
  if (firstTermPaymentRequired(partner)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, FIRST_TERM_PAYMENT_MESSAGE);
  }
}
