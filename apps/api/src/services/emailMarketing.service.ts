import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, escapeEmailHtml, renderEmailDesign, mergeEmailText, type EmailDesign } from "@nexaflow/shared";
import { sendEmail } from "./email.service";
import { emailUnsubscribeUrl } from "./emailUnsubscribe.service";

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
  skipped: number;
}

export function marketingEmailContent(contact: { id: string; name: string; email: string }, tenantId: string, subject: string, body: string, design?: EmailDesign | null) {
  const merge = { first_name: contact.name.trim().split(/\s+/)[0] || "Customer", email: contact.email };
  const rendered = design ? renderEmailDesign(design, merge, { mediaBaseUrl: process.env.API_URL }) : { html: toHtml(mergeEmailText(body, merge)), text: mergeEmailText(body, merge) };
  const unsubscribe = emailUnsubscribeUrl(tenantId, contact.id, contact.email);
  const footer = `<p style="font:12px Arial,sans-serif;color:#4b5563;text-align:center;padding:16px"><a style="color:#374151" href="${escapeEmailHtml(unsubscribe)}">Unsubscribe from marketing emails</a></p>`;
  return { to: contact.email, subject: mergeEmailText(subject.trim(), merge), text: `${rendered.text}\n\nUnsubscribe from marketing emails: ${unsubscribe}`, html: rendered.html.includes("</body>") ? rendered.html.replace("</body>", `${footer}</body>`) : rendered.html + footer,
    tenantId, requireDelivery: true, noTransportFallback: true, headers: { "List-Unsubscribe": `<${unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } };
}

export async function emailBroadcastToSegment(
  tenantId: string,
  segmentId: string,
  subject: string,
  body: string,
  design?: EmailDesign | null,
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
    emailOptedOut: boolean;
    email: { not: null };
    source?: { in: string[] };
  } = { tenantId, optedOut: false, emailOptedOut: false, email: { not: null } };
  if (segment.sources.length > 0) where.source = { in: segment.sources };

  const contacts = await prisma.contact.findMany({
    where,
    select: { id: true, email: true },
    take: BROADCAST_CAP,
  });

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const c of contacts) {
    try {
      const workspace = await prisma.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
      const current = await prisma.contact.findFirst({ where: { id: c.id, tenantId, email: c.email, optedOut: false, emailOptedOut: false }, select: { id: true, email: true, name: true } });
      const addressOptOut = current?.email ? await prisma.contact.findFirst({ where: { tenantId, email: { equals: current.email, mode: "insensitive" }, emailOptedOut: true }, select: { id: true } }) : null;
      if (!workspace || !current?.email || addressOptOut) { skipped += 1; continue; }
      await sendEmail(marketingEmailContent({ ...current, email: current.email }, tenantId, subject, body, design));
      sent += 1;
    } catch {
      failed += 1;
    }
  }
  return { total: contacts.length, sent, failed, skipped };
}
