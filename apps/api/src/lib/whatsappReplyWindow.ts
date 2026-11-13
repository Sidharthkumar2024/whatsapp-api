import { ApiError, ErrorCodes } from "@nexaflow/shared";

const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Pure (ADR-088): may a free-form message go out? Only within 24 hours of the
 * customer's last message; a thread with no message from them is closed.
 */
export function isReplyWindowOpen(lastInboundAt: Date | null | undefined, now = Date.now()): boolean {
  return !!lastInboundAt && now - lastInboundAt.getTime() < WHATSAPP_REPLY_WINDOW_MS;
}

/** Older and externally started threads may not have a local inbound timestamp. */
export function assertWhatsAppReplyWindow(lastInboundAt: Date | null | undefined): void {
  if (lastInboundAt && Date.now() - lastInboundAt.getTime() >= WHATSAPP_REPLY_WINDOW_MS) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "The 24-hour WhatsApp reply window has expired. Send an approved template or wait for the contact to reply.",
    );
  }
}
