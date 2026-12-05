import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";

const claimSchema = z.object({ purpose: z.literal("email-marketing-unsubscribe-v1"), tenantId: z.string().min(1).max(128), contactId: z.string().min(1).max(128), emailHash: z.string().regex(/^[a-f0-9]{64}$/), expiresAt: z.number().int().positive() }).strict();
const digestEmail = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
function secret(): string {
  const value = process.env.EMAIL_UNSUBSCRIBE_SECRET ?? process.env.JWT_SECRET;
  if (!value || value.length < 16) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Email unsubscribe signing is not configured.");
  return value;
}
function sign(payload: string): string { return createHmac("sha256", secret()).update(payload).digest("base64url"); }
export function createEmailUnsubscribeToken(tenantId: string, contactId: string, email: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ purpose: "email-marketing-unsubscribe-v1", tenantId, contactId, emailHash: digestEmail(email), expiresAt: now + 365 * 86_400_000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}
function readToken(token: string, now = Date.now()) {
  try {
    if (token.length > 2048) return null;
    const [payload, signature, excess] = token.split(".");
    if (!payload || !signature || excess !== undefined) return null;
    const expected = Buffer.from(sign(payload));
    const supplied = Buffer.from(signature);
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
    const parsed = claimSchema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    return parsed.success && parsed.data.expiresAt > now ? parsed.data : null;
  } catch { return null; }
}
/** Validate saved prerequisites without generating a token, connecting or sending. */
export function assertEmailUnsubscribeConfiguration(): string {
  const base = (process.env.API_URL ?? "").replace(/\/$/, "");
  let url: URL;
  try { url = new URL(base); } catch { throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A public API URL is required for email unsubscribe links."); }
  if (url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && ["127.0.0.1", "localhost"].includes(url.hostname))) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Email unsubscribe links require the public HTTPS API URL.");
  secret();
  return base;
}
export function emailUnsubscribeUrl(tenantId: string, contactId: string, email: string): string {
  const base = assertEmailUnsubscribeConfiguration();
  return `${base}/public/email-unsubscribe?token=${encodeURIComponent(createEmailUnsubscribeToken(tenantId, contactId, email))}`;
}
export async function readEmailUnsubscribe(token: string) {
  const claim = readToken(token);
  if (!claim) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This email unsubscribe link is invalid or has expired.");
  const contact = await prisma.contact.findFirst({ where: { id: claim.contactId, tenantId: claim.tenantId }, select: { id: true, tenantId: true, email: true, emailOptedOut: true } });
  if (!contact?.email || digestEmail(contact.email) !== claim.emailHash) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This email unsubscribe link is no longer valid for this address.");
  return contact;
}
export async function unsubscribeEmail(token: string): Promise<void> {
  const contact = await readEmailUnsubscribe(token);
  // Email-only consent; never change WhatsApp's shared optedOut flag.
  await prisma.contact.updateMany({ where: { tenantId: contact.tenantId, email: { equals: contact.email!, mode: "insensitive" }, emailOptedOut: false }, data: { emailOptedOut: true, emailUnsubscribedAt: new Date() } });
}
