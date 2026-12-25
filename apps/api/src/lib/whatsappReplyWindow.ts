import { ApiError, ErrorCodes } from "@nexaflow/shared";

const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Pure (ADR-088): may a free-form message go out? Only within 24 hours of the
 * customer's last message; a thread with no message from them is closed.
 */
export function isReplyWindowOpen(lastInboundAt: Date | null | undefined, now = Date.now()): boolean {
  return !!lastInboundAt && now - lastInboundAt.getTime() < WHATSAPP_REPLY_WINDOW_MS;
}

/** A chat the customer never wrote in is closed too: Meta accepts only a template there. */
export function assertWhatsAppReplyWindow(lastInboundAt: Date | null | undefined): void {
  if (!isReplyWindowOpen(lastInboundAt)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      lastInboundAt
        ? "The 24-hour WhatsApp reply window has expired. Send an approved template or wait for the contact to reply."
        : "This contact has not messaged you yet. Start the chat with an approved template.",
    );
  }
}
