import { MessageStatus } from "@nexaflow/shared";

const DELIVERY_RANK: Partial<Record<MessageStatus, number>> = {
  [MessageStatus.PENDING]: 0,
  [MessageStatus.SENT]: 1,
  [MessageStatus.DELIVERED]: 2,
  [MessageStatus.READ]: 3,
};

/** Meta explicitly warns that status webhooks can arrive out of order. */
export function resolveDeliveryStatus(
  current: MessageStatus,
  incoming: MessageStatus,
): MessageStatus {
  if (current === MessageStatus.FAILED) return current;
  if (incoming === MessageStatus.FAILED) {
    return current === MessageStatus.DELIVERED || current === MessageStatus.READ
      ? current
      : MessageStatus.FAILED;
  }
  const currentRank = DELIVERY_RANK[current] ?? 0;
  const incomingRank = DELIVERY_RANK[incoming] ?? 0;
  return incomingRank > currentRank ? incoming : current;
}

export function metaFailureReason(
  errors: Array<{
    code?: number;
    title?: string;
    message?: string;
    error_data?: { details?: string };
  }> | undefined,
): string {
  const error = errors?.[0];
  if (!error) return "Failed by Meta delivery status";
  const message =
    error.error_data?.details || error.message || error.title || "Meta delivery failed";
  return `${error.code ? `Meta ${error.code}: ` : ""}${message}`.slice(0, 500);
}

// Meta 131026 is the documented generic "message undeliverable" outcome and
// commonly means the destination is not a WhatsApp user. Suppress it from
// future batches only when the provider explicitly reports that final code;
// auth, throttling and transient platform failures must never poison a contact.
export function isConfirmedUnreachableRecipient(
  errors: Array<{ code?: number }> | undefined,
): boolean {
  return errors?.some((error) => error.code === 131026) === true;
}

/** Meta withheld a marketing template because this person got too many. */
export const META_MARKETING_LIMIT_CODE = 131049;

export function isMarketingLimitFailure(errors: Array<{ code?: number }> | undefined): boolean {
  return errors?.[0]?.code === META_MARKETING_LIMIT_CODE;
}
