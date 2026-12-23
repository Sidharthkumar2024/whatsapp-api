import nodemailer from "nodemailer";
import { prisma } from "@nexaflow/db";
import { encryptToken, decryptToken } from "../lib/tokenCrypto";
import { escapeEmailHtml, renderAuthEmailHtml } from "./email.service";

// =====================================================================
// SuperAdmin "Email / SMTP — Platform Configuration". Single-row platform
// SMTP credentials. The password is envelope-encrypted at rest and never
// returned raw. When enabled, platform email (incl. 2FA email OTP) sends
// through these creds instead of the SMTP_* env vars.
// =====================================================================

const CONFIG_ID = "default";
const LEGACY_OTP_SUBJECTS = ["Your NexaFlow verification code", "Your Nexa Flow verification code"];
const DEFAULT_OTP_SUBJECT = "Your Nexadly verification code";
const OTP_EXPIRY = "This code expires in {{minutes}} minutes.";
const OTP_NOTICE = "Keep this code private. If you didn't request it, you can ignore this email.";
// Saved copies of earlier defaults follow the current wording; edited ones are kept.
const LEGACY_OTP_TEMPLATES = [
  "Your verification code is {{code}}. It expires in {{minutes}} minutes. If you did not request this, ignore this email.",
  `Your Nexa Flow verification code is {{code}}.\n\n${OTP_EXPIRY} ${OTP_NOTICE}`,
];
const DEFAULT_OTP_TEMPLATE = `Your Nexadly verification code is {{code}}.\n\n${OTP_EXPIRY} ${OTP_NOTICE}`;

export interface SmtpConfigInput {
  host?: string;
  port?: number;
  secure?: boolean;
  username?: string;
  /** Optional on update: blank/omitted preserves the stored password. */
  password?: string;
  fromEmail?: string;
  fromName?: string;
  otpSubject?: string;
  otpTemplate?: string;
  enabled?: boolean;
}

export interface SafeSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromEmail: string;
  fromName: string;
  otpSubject: string;
  otpTemplate: string;
  enabled: boolean;
  hasPassword: boolean;
  passwordLast4: string | null;
}

export interface ActiveSmtpCreds {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
}

const last4 = (s: string) => (s.length >= 4 ? s.slice(-4) : s);

/** Pure: trim + default the non-secret fields. Exported for unit testing. */
export function normalizeSmtpInput(input: SmtpConfigInput): {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromEmail: string;
  fromName: string;
  otpSubject: string;
  otpTemplate: string;
  enabled: boolean;
} {
  const port = Number(input.port);
  return {
    host: (input.host ?? "").trim(),
    port: Number.isFinite(port) && port > 0 ? Math.floor(port) : 587,
    secure: Boolean(input.secure),
    username: (input.username ?? "").trim(),
    fromEmail: (input.fromEmail ?? "").trim(),
    fromName: (input.fromName ?? "").trim() || "Nexadly",
    otpSubject: (input.otpSubject ?? "").trim() || DEFAULT_OTP_SUBJECT,
    otpTemplate: (input.otpTemplate ?? "").trim() || DEFAULT_OTP_TEMPLATE,
    enabled: Boolean(input.enabled),
  };
}

/**
 * Render the configured 2FA email. Recognize the original stored default so
 * existing accounts get the branded layout while custom templates are retained.
 */
export function renderOtpEmail(
  template: { subject: string; body: string },
  vars: { code: string; minutes?: number; appName?: string },
): { subject: string; text: string; html: string } {
  const values = { code: vars.code, minutes: String(vars.minutes ?? 10), appName: vars.appName ?? "Nexadly" };
  const substitute = (source: string, html = false) => source.replace(
    /\{\{\s*(code|minutes|appName)\s*\}\}/g,
    (_match, key: keyof typeof values) => html ? escapeEmailHtml(values[key]) : values[key],
  );
  const defaultBody = !template.body || template.body === DEFAULT_OTP_TEMPLATE || LEGACY_OTP_TEMPLATES.includes(template.body);
  const subjectTemplate = defaultBody && LEGACY_OTP_SUBJECTS.includes(template.subject) ? DEFAULT_OTP_SUBJECT : template.subject;
  const subject = substitute(subjectTemplate).trim() || DEFAULT_OTP_SUBJECT;
  const text = substitute(defaultBody ? DEFAULT_OTP_TEMPLATE : template.body);
  if (defaultBody) {
    return {
      subject,
      text,
      html: renderAuthEmailHtml("Your one-time verification code", `
        <p>Use this code to continue your Nexadly security check.</p>
        <p style="display:inline-block;margin:0;padding:12px 18px;background:#ecfdf5;color:#065f46;border-radius:6px;font-size:24px;font-weight:bold;letter-spacing:4px">${escapeEmailHtml(vars.code)}</p>
        <p>${substitute(OTP_EXPIRY, true)} ${OTP_NOTICE}</p>
      `),
    };
  }
  const html = template.body.includes("<")
    ? substitute(template.body, true)
    : `<p>${escapeEmailHtml(text).replace(/\n/g, "<br/>")}</p>`;
  return { subject, text, html };
}

interface ConfigRow {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromEmail: string;
  fromName: string;
  otpSubject: string;
  otpTemplate: string;
  enabled: boolean;
  passwordCipher: string | null;
  passwordLast4: string | null;
}

export function toSafeSmtpConfig(row: ConfigRow): SafeSmtpConfig {
  return {
    host: row.host,
    port: row.port,
    secure: row.secure,
    username: row.username,
    fromEmail: row.fromEmail,
    fromName: row.fromName,
    otpSubject: row.otpSubject,
    otpTemplate: row.otpTemplate,
    enabled: row.enabled,
    hasPassword: Boolean(row.passwordCipher),
    passwordLast4: row.passwordLast4 ?? null,
  };
}

const EMPTY: SafeSmtpConfig = {
  host: "",
  port: 587,
  secure: false,
  username: "",
  fromEmail: "",
  fromName: "Nexadly",
  otpSubject: DEFAULT_OTP_SUBJECT,
  otpTemplate: DEFAULT_OTP_TEMPLATE,
  enabled: false,
  hasPassword: false,
  passwordLast4: null,
};

export async function getSafeSmtpConfig(): Promise<SafeSmtpConfig> {
  const row = await prisma.smtpConfig.findUnique({ where: { id: CONFIG_ID } });
  return row ? toSafeSmtpConfig(row) : EMPTY;
}

export async function saveSmtpConfig(
  input: SmtpConfigInput,
  userId?: string,
): Promise<SafeSmtpConfig> {
  const norm = normalizeSmtpInput(input);
  const hasNewPassword =
    typeof input.password === "string" && input.password.trim().length > 0;
  const secretFields = hasNewPassword
    ? {
        passwordCipher: encryptToken(input.password!.trim()),
        passwordLast4: last4(input.password!.trim()),
      }
    : {};
  const row = await prisma.smtpConfig.upsert({
    where: { id: CONFIG_ID },
    update: { ...norm, ...secretFields, updatedByUserId: userId ?? null },
    create: {
      id: CONFIG_ID,
      ...norm,
      ...secretFields,
      updatedByUserId: userId ?? null,
    },
  });
  return toSafeSmtpConfig(row);
}

/**
 * Decrypted creds for actually sending. Returns null when SMTP isn't fully
 * configured or is disabled — callers then fall back to env / provider.
 */
export async function getActiveSmtpCreds(): Promise<ActiveSmtpCreds | null> {
  const row = await prisma.smtpConfig.findUnique({ where: { id: CONFIG_ID } });
  if (!row || !row.enabled || !row.host || !row.username || !row.passwordCipher) {
    return null;
  }
  const pass = decryptToken(row.passwordCipher);
  if (!pass) return null;
  return {
    host: row.host,
    port: row.port,
    secure: row.secure,
    user: row.username,
    pass,
    fromEmail: row.fromEmail || row.username,
    fromName: row.fromName || "Nexadly",
  };
}

/**
 * Send a one-off test email through the SAVED creds — regardless of the
 * `enabled` flag — so an admin can validate the config before turning it on.
 */
export async function sendTestEmail(to: string): Promise<void> {
  const row = await prisma.smtpConfig.findUnique({ where: { id: CONFIG_ID } });
  if (!row || !row.host || !row.username || !row.passwordCipher) {
    throw new Error(
      "SMTP is not fully configured — set host, username, and password first.",
    );
  }
  const pass = decryptToken(row.passwordCipher);
  if (!pass) throw new Error("Stored SMTP password could not be decrypted.");
  const transporter = nodemailer.createTransport({
    host: row.host,
    port: row.port,
    secure: row.secure,
    auth: { user: row.username, pass },
  });
  const fromEmail = row.fromEmail || row.username;
  await transporter.sendMail({
    from: `${row.fromName || "Nexadly"} <${fromEmail}>`,
    to,
    subject: "Nexadly SMTP test",
    text: "This is a test email confirming your Nexadly SMTP configuration works.",
  });
}
