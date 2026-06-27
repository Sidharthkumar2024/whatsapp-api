import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { sendEmail } from "./email.service";

// =====================================================================
// Email marketing — broadcast an email to every contact in a segment (mirrors
// sms.broadcastToSegment). Reuses email.service.sendEmail (tenant SMTP / custom
// from). toHtml is pure + unit-tested.
// =====================================================================

const BROADCAST_CAP = 500;

/** Pure: turn a plain-text body into safe minimal HTML (escape + newlines). */
export function toHtml(body: string): string {
  const esc = body.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<p>${esc.replace(/\r?\n/g, "<br>")}</p>`;
}

export interface EmailBroadcastResult {
  total: number;
  sent: number;
  failed: number;
}

export async function emailBroadcastToSegment(
  tenantId: string,
  segmentId: string,
  subject: string,
  body: string,
): Promise<EmailBroadcastResult> {
  if (!subject?.trim() || !body?.trim()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Subject and body are required.");
  }
  const segment = await prisma.segment.findFirst({ where: { id: segmentId, tenantId } });
  if (!segment) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Segment not found.");
  }

  const where: {
    tenantId: string;
    optedOut: boolean;
    email: { not: null };
    source?: { in: string[] };
  } = { tenantId, optedOut: false, email: { not: null } };
  if (segment.sources.length > 0) where.source = { in: segment.sources };

  const contacts = await prisma.contact.findMany({
    where,
    select: { id: true, email: true },
    take: BROADCAST_CAP,
  });

  const html = toHtml(body);
  let sent = 0;
  let failed = 0;
  for (const c of contacts) {
    if (!c.email) {
      failed += 1;
      continue;
    }
    try {
      await sendEmail({ to: c.email, subject: subject.trim(), text: body, html, tenantId });
      sent += 1;
    } catch {
      failed += 1;
    }
  }
  return { total: contacts.length, sent, failed };
}
