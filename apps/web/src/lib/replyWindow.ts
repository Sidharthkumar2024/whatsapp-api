/** WhatsApp allows a free-form reply for 24 hours after the customer's last message. */
export function replyWindowOpen(channel: string, lastInboundAt: string | null, now = Date.now()): boolean {
  if (channel !== "WHATSAPP") return true;
  return lastInboundAt !== null && now - new Date(lastInboundAt).getTime() < 24 * 60 * 60 * 1000;
}
