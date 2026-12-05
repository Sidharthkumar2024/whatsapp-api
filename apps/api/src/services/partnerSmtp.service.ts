/**
 * A partner's own SMTP server. When enabled, emails for the partner and for
 * customers it sold go out through it, from the partner's address. If a send
 * fails, the platform's normal email path takes over so no email is lost, and
 * the failure shows on the partner's settings.
 *
 * Safety:
 *  - Only ports 25/465/587/2525. The host must resolve to public addresses
 *    only; we connect to the vetted IP and check TLS against the real
 *    hostname, so DNS can't be switched to an internal address afterwards.
 *  - Plain connections must upgrade to TLS before the password is sent.
 *  - The password is envelope-encrypted and never returned; errors are
 *    trimmed and never include it.
 *  - Enabling needs a successful test with the current settings.
 */
import nodemailer from "nodemailer";
import { assertSmtpAcceptance } from "../lib/emailAcceptance";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { resolvePublicWebhookDestination } from "../lib/ssrfGuard";

export const SMTP_PORTS = [25, 465, 587, 2525] as const;
const TEST_COOLDOWN_MS = 20_000;

export interface PartnerSmtpInput {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  /** Blank keeps the saved password. */
  password?: string;
  fromEmail: string;
  fromName: string;
  enabled: boolean;
}

export interface PartnerSmtpCreds {
  partnerTenantId: string;
  host: string; port: number; secure: boolean; user: string; pass: string; fromEmail: string; fromName: string;
}

type Row = NonNullable<Awaited<ReturnType<typeof prisma.partnerSmtpConfig.findUnique>>>;

export function toSafe(row: Row | null) {
  if (!row) return null;
  return {
    host: row.host, port: row.port, secure: row.secure, username: row.username, fromEmail: row.fromEmail, fromName: row.fromName,
    enabled: row.enabled, hasPassword: !!row.passwordCipher, passwordLast4: row.passwordLast4,
    verifiedAt: row.verifiedAt, lastTestedAt: row.lastTestedAt, lastError: row.lastError, lastFailedAt: row.lastFailedAt,
  };
}

/** Pure: did anything that affects the connection change? Then a new test is needed. */
export function connectionChanged(before: Pick<Row, "host" | "port" | "secure" | "username" | "fromEmail"> | null, input: PartnerSmtpInput): boolean {
  if (!before) return true;
  return before.host !== input.host || before.port !== input.port || before.secure !== input.secure
    || before.username !== input.username || before.fromEmail !== input.fromEmail || !!input.password;
}

export function trimError(err: unknown, secret?: string): string {
  let msg = err instanceof Error ? err.message : String(err);
  if (secret) msg = msg.split(secret).join("***");
  return msg.replace(/\s+/g, " ").slice(0, 300);
}

/** Partner whose SMTP a tenant's emails use: itself if a partner, else its parent partner. */
export async function smtpPartnerFor(tenantId: string): Promise<string | null> {
  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, type: true, parentTenant: { select: { id: true, type: true } } },
  });
  if (!t) return null;
  if (t.type === "WHITE_LABEL") return t.id;
  return t.parentTenant?.type === "WHITE_LABEL" ? t.parentTenant.id : null;
}

export async function getPartnerSmtp(partnerTenantId: string) {
  return toSafe(await prisma.partnerSmtpConfig.findUnique({ where: { partnerTenantId } }));
}

export async function savePartnerSmtp(partnerTenantId: string, input: PartnerSmtpInput, userId: string) {
  if (!SMTP_PORTS.includes(input.port as (typeof SMTP_PORTS)[number])) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Use port ${SMTP_PORTS.join(", ")}.`);
  }
  const before = await prisma.partnerSmtpConfig.findUnique({ where: { partnerTenantId } });
  const password = input.password?.trim();
  if (!before?.passwordCipher && !password) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter the SMTP password.");
  const changed = connectionChanged(before, input);
  const verified = changed ? null : before!.verifiedAt;
  if (input.enabled && !verified) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Save, then send a test email. You can turn it on once the test works.");
  }
  const data = {
    host: input.host, port: input.port, secure: input.secure, username: input.username,
    fromEmail: input.fromEmail, fromName: input.fromName, enabled: input.enabled, updatedById: userId,
    verifiedAt: verified,
    ...(password ? { passwordCipher: encryptToken(password), passwordLast4: password.slice(-4) } : {}),
  };
  const row = await prisma.partnerSmtpConfig.upsert({
    where: { partnerTenantId },
    create: { partnerTenantId, ...data },
    update: data,
  });
  return { config: toSafe(row)!, changed };
}

/** Resolves the host to a vetted public IP, or throws a readable error. */
export async function vetSmtpHost(host: string): Promise<string> {
  let addr: string | undefined;
  try {
    const { lookup } = await resolvePublicWebhookDestination(`https://${host}`);
    addr = await new Promise<string>((resolve, reject) =>
      lookup(host, {}, (err, address) => (err ? reject(err) : resolve(String(address)))));
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "That SMTP host can't be used. It must be a public mail server.");
  }
  return addr!;
}

async function transportFor(creds: Omit<PartnerSmtpCreds, "partnerTenantId">) {
  const ip = await vetSmtpHost(creds.host);
  return nodemailer.createTransport({
    host: ip,
    port: creds.port,
    secure: creds.secure,
    requireTLS: !creds.secure,
    tls: { servername: creds.host },
    auth: { user: creds.user, pass: creds.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

export async function sendViaPartnerSmtp(creds: PartnerSmtpCreds, mail: {
  to: string; subject: string; text: string; html?: string;
  headers?: Record<string, string>;
  beforeSend?: () => Promise<void>;
  requireAcceptance?: boolean;
  attachments?: Array<{ filename: string; content: Buffer | string; contentType?: string }>;
}) {
  const transport = await transportFor(creds);
  await mail.beforeSend?.();
  const result: unknown = await transport.sendMail({
    from: `${creds.fromName.replace(/[<>"]/g, "")} <${creds.fromEmail}>`,
    to: mail.to, subject: mail.subject, text: mail.text, html: mail.html, headers: mail.headers, attachments: mail.attachments,
  });
  if (mail.requireAcceptance) assertSmtpAcceptance(result, mail.to);
}

async function credsFromRow(row: Row): Promise<PartnerSmtpCreds | null> {
  if (!row.passwordCipher) return null;
  const pass = decryptToken(row.passwordCipher);
  if (!pass) return null;
  return {
    partnerTenantId: row.partnerTenantId, host: row.host, port: row.port, secure: row.secure,
    user: row.username, pass, fromEmail: row.fromEmail, fromName: row.fromName,
  };
}

/** Creds for sending a tenant's email, or null to use the platform path. */
export async function activePartnerSmtpFor(tenantId: string): Promise<PartnerSmtpCreds | null> {
  const partnerId = await smtpPartnerFor(tenantId);
  if (!partnerId) return null;
  const row = await prisma.partnerSmtpConfig.findUnique({ where: { partnerTenantId: partnerId } });
  if (!row?.enabled || !row.verifiedAt) return null;
  return credsFromRow(row);
}

export async function requiresPartnerAppSmtp(tenantId: string): Promise<boolean> {
  const partnerId = await smtpPartnerFor(tenantId);
  if (!partnerId) return false;
  return Boolean(await prisma.partnerAndroidOrder.findFirst({
    where: { tenantId: partnerId, status: "PAID" }, select: { id: true },
  }));
}

export async function recordPartnerSmtpFailure(partnerTenantId: string, err: unknown, secret?: string) {
  await prisma.partnerSmtpConfig.update({
    where: { partnerTenantId },
    data: { lastError: trimError(err, secret), lastFailedAt: new Date() },
  }).catch(() => undefined);
}

/** Sends a test through the saved settings (enabled or not) and records the result. */
export async function testPartnerSmtp(partnerTenantId: string, to: string, now = new Date()) {
  const row = await prisma.partnerSmtpConfig.findUnique({ where: { partnerTenantId } });
  if (!row) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Save your SMTP settings first.");
  if (row.lastTestedAt && now.getTime() - row.lastTestedAt.getTime() < TEST_COOLDOWN_MS) {
    throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Wait a few seconds before testing again.");
  }
  const creds = await credsFromRow(row);
  if (!creds) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter the SMTP password and save again.");
  await prisma.partnerSmtpConfig.update({ where: { partnerTenantId }, data: { lastTestedAt: now } });
  try {
    await sendViaPartnerSmtp(creds, {
      to,
      subject: "SMTP test",
      text: `This test email was sent through ${creds.host}. Your SMTP settings work.`,
    });
  } catch (err) {
    const message = err instanceof ApiError ? err.message : trimError(err, creds.pass);
    await prisma.partnerSmtpConfig.update({ where: { partnerTenantId }, data: { lastError: message, lastFailedAt: now, verifiedAt: null } });
    return { ok: false as const, error: message };
  }
  await prisma.partnerSmtpConfig.update({ where: { partnerTenantId }, data: { verifiedAt: now, lastError: null } });
  return { ok: true as const };
}

export async function deletePartnerSmtp(partnerTenantId: string) {
  await prisma.partnerSmtpConfig.deleteMany({ where: { partnerTenantId } });
}
