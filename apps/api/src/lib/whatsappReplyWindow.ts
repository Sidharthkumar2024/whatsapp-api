import { ApiError, ErrorCodes } from "@nexaflow/shared";

const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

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
