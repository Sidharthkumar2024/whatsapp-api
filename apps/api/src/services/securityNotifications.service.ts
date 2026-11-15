import { prisma } from "@nexaflow/db";
import { sendEmail } from "./email.service";
import { logger } from "../lib/logger";

// =====================================================================
// Security-alert emails. When a sensitive account-security change happens
// (2FA enabled/disabled, recovery codes regenerated) we email the account
// owner so an attacker who tampers with these settings can't do so silently.
// Best-effort: a send failure must never block the underlying action.
// =====================================================================

export type SecurityEvent =
  | "two_factor_enabled"
  | "two_factor_disabled"
  | "recovery_codes_regenerated"
  | "passkey_added"
  | "passkey_removed";

const COPY: Record<SecurityEvent, { subject: string; body: string }> = {
  two_factor_enabled: {
    subject: "Two-factor authentication enabled",
    body: "Two-factor authentication was just enabled on your {{appName}} account. If this wasn't you, change your password and review your security settings immediately.",
  },
  two_factor_disabled: {
    subject: "Two-factor authentication disabled",
    body: "Two-factor authentication was just disabled on your {{appName}} account. If this wasn't you, re-enable it and change your password immediately.",
  },
  passkey_added: {
    subject: "A passkey was added to your account",
    body: "A new passkey was just added to your {{appName}} account. It can be used to sign in without a password. If this wasn't you, remove it under Security and change your password immediately.",
  },
  passkey_removed: {
    subject: "A passkey was removed from your account",
    body: "A passkey was just removed from your {{appName}} account. If this wasn't you, secure your account immediately.",
  },
  recovery_codes_regenerated: {
    subject: "Your recovery codes were regenerated",
    body: "A new set of two-factor recovery codes was generated for your {{appName}} account, so your previous codes no longer work. If this wasn't you, secure your account immediately.",
  },
};

/** Pure: render a security-alert email. Exported for unit testing. */
export function buildSecurityAlertEmail(
  event: SecurityEvent,
  appName = "NexaFlow",
): { subject: string; text: string; html: string } {
  const c = COPY[event];
  const text = c.body.replace(/\{\{\s*appName\s*\}\}/g, appName);
  return { subject: c.subject, text, html: `<p>${text}</p>` };
}

/** Best-effort: email the user about a security change. Never throws. */
export async function sendSecurityAlert(userId: string, event: SecurityEvent): Promise<void> {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, tenantId: true },
    });
    if (!user?.email) return;
    const mail = buildSecurityAlertEmail(event);
    await sendEmail({
      to: user.email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      tenantId: user.tenantId ?? undefined,
    });
  } catch (err) {
    logger.warn({ err, userId, event }, "Failed to send security alert email");
  }
}
