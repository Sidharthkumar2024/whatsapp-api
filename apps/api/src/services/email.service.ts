import nodemailer, { type Transporter } from "nodemailer";
import { assertSmtpAcceptance, EmailAcceptanceError } from "../lib/emailAcceptance";
import { assertEmailUnsubscribeConfiguration } from "./emailUnsubscribe.service";

interface EmailAttachment {
  filename: string;
  content: Buffer | string;
  contentType?: string;
}

interface EmailPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
  /** Authentication email must use a real transport in production. */
  authentication?: boolean;
  /** Paid branded apps send authentication messages through their partner's SMTP. */
  brandedAuthentication?: boolean;
  requireDelivery?: boolean;
  idempotencyKey?: string;
  headers?: Record<string, string>;
  beforeSend?: () => Promise<void>;
  /** Marketing outboxes must not fail over after an uncertain provider write. */
  noTransportFallback?: boolean;
  /**
   * T-041: optional tenant id. When set AND the tenant has a
   * verified custom email domain (within the 30-day TTL), the FROM
   * header is overridden to use the tenant's address. Otherwise the
   * platform-default sender is used.
   */
  tenantId?: string;
}

let smtpTransporter: Transporter | null = null;

function getProvider(): string {
  return (process.env.EMAIL_PROVIDER ?? (process.env.SMTP_HOST ? "smtp" : "console"))
    .toLowerCase()
    .trim();
}

function isStrictDelivery(): boolean {
  return process.env.EMAIL_STRICT_DELIVERY === "true";
}

function getFromAddress(): string {
  return (
    process.env.SMTP_FROM ??
    process.env.EMAIL_FROM ??
    process.env.EMAIL_FROM_ADDRESS ??
    process.env.SMTP_USER ??
    "noreply@nexaflow.ai"
  );
}

function getFormattedFrom(
  override?: { address: string; name: string | null } | null,
): string {
  if (override?.address) {
    const name = override.name ?? process.env.EMAIL_FROM_NAME ?? "NexaFlow AI";
    return `${name} <${override.address}>`;
  }
  const from = getFromAddress();
  if (from.includes("<")) return from;
  const name = process.env.EMAIL_FROM_NAME ?? "NexaFlow AI";
  return `${name} <${from}>`;
}

function getSmtpTransporter(): Transporter {
  if (smtpTransporter) return smtpTransporter;

  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT ?? 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD ?? process.env.SMTP_PASS;
  const secure =
    process.env.SMTP_SECURE === "true" ||
    (process.env.SMTP_SECURE !== "false" && port === 465);

  if (!host || !user || !pass) {
    throw new Error("SMTP_HOST, SMTP_USER, and SMTP_PASSWORD are required for SMTP email");
  }

  smtpTransporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
  return smtpTransporter;
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

type EnrichedPayload = EmailPayload & {
  overrideFrom?: { address: string; name: string | null };
};

function attachmentToBase64(attachment: EmailAttachment): string {
  return Buffer.isBuffer(attachment.content)
    ? attachment.content.toString("base64")
    : Buffer.from(attachment.content, "utf8").toString("base64");
}

async function sendViaResend(payload: EnrichedPayload, requiredDelivery: boolean): Promise<void> {
  const resendKey = process.env.RESEND_API_KEY;
  if (!resendKey) {
    if (requiredDelivery) throw new Error("Email transport is not configured.");
    console.warn("[email] RESEND_API_KEY missing; falling back to console");
    return sendViaConsole(payload);
  }
  await payload.beforeSend?.();
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    ...(requiredDelivery ? { signal: AbortSignal.timeout(30_000) } : {}),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${resendKey}`,
      ...(payload.idempotencyKey ? { "Idempotency-Key": payload.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: getFormattedFrom(payload.overrideFrom),
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
      ...(payload.headers ? { headers: payload.headers } : {}),
      attachments: payload.attachments?.map((attachment) => ({
        filename: attachment.filename,
        content: attachmentToBase64(attachment),
        ...(attachment.contentType ? { content_type: attachment.contentType } : {}),
      })),
    }),
  });
  if (!res.ok) {
    if (requiredDelivery) throw new Error(`Email provider rejected delivery (${res.status}).`);
    const body = await res.text();
    console.error("[email] resend failed", res.status, body);
    if (isStrictDelivery()) {
      throw new Error(`Resend API error: ${res.status}`);
    }
    console.warn(
      "[email] EMAIL_STRICT_DELIVERY is not enabled; falling back to console delivery",
    );
    return sendViaConsole(payload);
  }
  if (payload.noTransportFallback) {
    const data = await res.json().catch(() => null) as { id?: unknown } | null;
    if (!data || typeof data.id !== "string" || !data.id) throw new EmailAcceptanceError("UNKNOWN");
  }
}

async function sendViaSmtp(
  payload: EnrichedPayload,
  creds?: import("./smtpConfig.service").ActiveSmtpCreds,
): Promise<void> {
  // A tenant custom-from always wins; otherwise admin-SMTP creds carry their
  // own configured From, and env-SMTP uses the env default.
  const transporter = creds
    ? nodemailer.createTransport({
        host: creds.host,
        port: creds.port,
        secure: creds.secure,
        auth: { user: creds.user, pass: creds.pass },
      })
    : getSmtpTransporter();
  const from =
    !payload.overrideFrom && creds
      ? `${creds.fromName} <${creds.fromEmail}>`
      : getFormattedFrom(payload.overrideFrom);
  await payload.beforeSend?.();
  const result: unknown = await transporter.sendMail({
    from,
    to: payload.to,
    subject: payload.subject,
    text: payload.text,
    html: payload.html,
    headers: payload.headers,
    attachments: payload.attachments?.map((attachment) => ({
      filename: attachment.filename,
      content: attachment.content,
      contentType: attachment.contentType,
    })),
    ...(payload.idempotencyKey ? { messageId: `<${payload.idempotencyKey}@nexadly.com>` } : {}),
  });
  if (payload.noTransportFallback) assertSmtpAcceptance(result, payload.to);
}

function sendViaConsole(payload: EnrichedPayload): void {
  console.log("\n📧 [email:dev]", {
    from: getFormattedFrom(payload.overrideFrom),
    to: payload.to,
    subject: payload.subject,
    attachments: payload.attachments?.map((attachment) => ({
      filename: attachment.filename,
      bytes: Buffer.isBuffer(attachment.content)
        ? attachment.content.length
        : Buffer.byteLength(attachment.content, "utf8"),
      contentType: attachment.contentType,
    })),
  });
  console.log(payload.text);
  console.log("---");
}

export async function sendEmail(payload: EmailPayload): Promise<void> {
  const authenticationDelivery = payload.authentication === true && process.env.NODE_ENV === "production";
  const requiredDelivery = authenticationDelivery || payload.requireDelivery === true;
  const requiresPartner = payload.brandedAuthentication && payload.tenantId
    ? await (await import("./partnerSmtp.service")).requiresPartnerAppSmtp(payload.tenantId)
    : false;
  // T-041: tenant custom-from override. Resolve once + stash on
  // payload so the per-provider implementations can read it. We
  // lazy-import emailDomain.service to avoid the circular dep
  // (emailDomain reads tenants, which sometimes need to email).
  const enriched: EmailPayload & {
    overrideFrom?: { address: string; name: string | null };
  } = { ...payload };
  if (payload.tenantId) {
    try {
      const { getVerifiedTenantSender } = await import("./emailDomain.service");
      const sender = await getVerifiedTenantSender(payload.tenantId);
      if (sender) enriched.overrideFrom = sender;
    } catch (err) {
      console.warn(
        "[email] tenant sender lookup failed; using platform default:",
        describeError(err),
      );
    }
  }

  // A partner's own SMTP, when verified and enabled, sends mail for the partner
  // and the customers it sold. On failure the platform path below takes over
  // so the email still goes out, and the partner sees the error in settings.
  if (payload.tenantId) {
    let partnerSmtp: import("./partnerSmtp.service").PartnerSmtpCreds | null = null;
    try {
      const svc = await import("./partnerSmtp.service");
      partnerSmtp = await svc.activePartnerSmtpFor(payload.tenantId);
      if (partnerSmtp) {
        await svc.sendViaPartnerSmtp(partnerSmtp, {
          to: payload.to, subject: payload.subject, text: payload.text, html: payload.html,
          headers: payload.headers,
          beforeSend: payload.beforeSend,
          requireAcceptance: payload.noTransportFallback,
          attachments: payload.attachments?.map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType })),
        });
        return;
      }
    } catch (err) {
      if (partnerSmtp && payload.noTransportFallback) throw err;
      if (partnerSmtp) {
        const svc = await import("./partnerSmtp.service");
        await svc.recordPartnerSmtpFailure(partnerSmtp.partnerTenantId, err, partnerSmtp.pass);
      }
      if (!requiresPartner) console.warn("[email] partner SMTP failed; using platform delivery");
    }
  }
  if (requiresPartner) throw new Error("Branded authentication email requires working partner SMTP.");

  // SuperAdmin platform SMTP, when configured + enabled, takes precedence over
  // the env/provider path (covers 2FA email OTP and all platform mail).
  try {
    const { getActiveSmtpCreds } = await import("./smtpConfig.service");
    const adminSmtp = await getActiveSmtpCreds();
    if (adminSmtp) return await sendViaSmtp(enriched, adminSmtp);
  } catch (err) {
    if (authenticationDelivery) throw new Error("Authentication email transport is unavailable.");
    if (requiredDelivery) throw err;
    console.warn(
      "[email] admin SMTP lookup failed; using env/provider:",
      describeError(err),
    );
  }

  const provider = getProvider();
  try {
    if (provider === "resend") return await sendViaResend(enriched, requiredDelivery);
    if (provider === "smtp") return await sendViaSmtp(enriched);
    if (authenticationDelivery) throw new Error("Authentication email transport is not configured.");
    if (requiredDelivery) throw new Error("Email transport is not configured.");
    return sendViaConsole(enriched);
  } catch (error) {
    if (authenticationDelivery) throw new Error("Authentication email delivery failed.");
    if (requiredDelivery) throw error;
    console.error(`[email] ${provider} delivery failed`, describeError(error));
    if (isStrictDelivery()) throw error;
    console.warn(
      "[email] EMAIL_STRICT_DELIVERY is not enabled; falling back to console delivery",
    );
    return sendViaConsole(enriched);
  }
}

export async function verifyEmailTransport(): Promise<{
  ok: boolean;
  provider: string;
  message: string;
}> {
  const provider = getProvider();
  if (provider === "smtp") {
    await getSmtpTransporter().verify();
    return { ok: true, provider, message: "SMTP transport is ready" };
  }
  if (provider === "resend" && !process.env.RESEND_API_KEY) {
    return { ok: false, provider, message: "RESEND_API_KEY is not configured" };
  }
  return { ok: true, provider, message: "Console email transport is ready" };
}

export interface MarketingEmailReadiness {
  configured: boolean;
  transport: "PARTNER_SMTP" | "PLATFORM_SMTP" | "ENV_SMTP" | "RESEND" | null;
  senderPolicy: "PARTNER" | "WORKSPACE_VERIFIED" | "PLATFORM";
  reason: "TRANSPORT_NOT_CONFIGURED" | "CONFIGURATION_UNAVAILABLE" | "UNSUBSCRIBE_NOT_CONFIGURED" | null;
  checkedAt: string;
  deliveryVerified: false;
}

/** Saved configuration only: never create a transport, resolve DNS or contact a provider. */
export async function getMarketingEmailReadiness(tenantId: string): Promise<MarketingEmailReadiness> {
  const result: MarketingEmailReadiness = { configured: false, transport: null, senderPolicy: "PLATFORM", reason: "TRANSPORT_NOT_CONFIGURED", checkedAt: new Date().toISOString(), deliveryVerified: false };
  try {
    const { activePartnerSmtpFor } = await import("./partnerSmtp.service");
    if (await activePartnerSmtpFor(tenantId)) {
      result.transport = "PARTNER_SMTP"; result.senderPolicy = "PARTNER";
    } else {
      const { getActiveSmtpCreds } = await import("./smtpConfig.service");
      if (await getActiveSmtpCreds()) result.transport = "PLATFORM_SMTP";
      else {
        const provider = getProvider();
        const port = Number(process.env.SMTP_PORT ?? 587);
        if (provider === "smtp" && process.env.SMTP_HOST && process.env.SMTP_USER && (process.env.SMTP_PASSWORD ?? process.env.SMTP_PASS) && Number.isInteger(port) && port > 0 && port <= 65535) result.transport = "ENV_SMTP";
        else if (provider === "resend" && process.env.RESEND_API_KEY) result.transport = "RESEND";
      }
      // Match the existing send policy: only non-partner transports apply the
      // current, verified workspace From address; an expired verification falls back.
      const { getVerifiedTenantSender } = await import("./emailDomain.service");
      if (await getVerifiedTenantSender(tenantId)) result.senderPolicy = "WORKSPACE_VERIFIED";
    }
  } catch { return { ...result, configured: false, reason: "CONFIGURATION_UNAVAILABLE" }; }
  if (!result.transport) return result;
  try { assertEmailUnsubscribeConfiguration(); }
  catch { return { ...result, reason: "UNSUBSCRIBE_NOT_CONFIGURED" }; }
  return { ...result, configured: true, reason: null };
}

const AUTH_EMAIL_BRAND = "Nexa Flow by Nexadly";
const EMAIL_HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeEmailHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => EMAIL_HTML_ENTITIES[character]);
}

export function renderAuthEmailHtml(title: string, bodyHtml: string, partnerBrand?: string): string {
  const displayBrand = escapeEmailHtml(partnerBrand || AUTH_EMAIL_BRAND);
  const footer = partnerBrand ? displayBrand : "Nexadly Technologies Private Limited";
  return `
    <div style="max-width:560px;margin:0 auto;padding:24px;font-family:Arial,sans-serif;line-height:1.6;color:#111827">
      <p style="margin:0 0 20px;color:#047857;font-size:16px;font-weight:bold">${displayBrand}</p>
      <h1 style="margin:0 0 16px;font-size:24px;line-height:1.3">${escapeEmailHtml(title)}</h1>
      ${bodyHtml}
      <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e5e7eb;color:#4b5563;font-size:13px">${footer}</p>
    </div>
  `;
}

function authEmailButton(url: string, label: string): string {
  return `<a href="${escapeEmailHtml(url)}" style="display:inline-block;background:#047857;color:#ffffff;padding:12px 18px;border-radius:6px;font-weight:bold;text-decoration:none">${escapeEmailHtml(label)}</a>`;
}

export function buildPasswordResetEmail(
  to: string,
  resetUrl: string,
  partnerBrand?: string,
): EmailPayload {
  const subject = `Reset your ${partnerBrand || "Nexa Flow"} password`;
  const intro = "We received a request to reset your password.";
  const expiry = "This link expires in 30 minutes.";
  const notice = "If you didn't request a reset, you can ignore this email.";
  return {
    to,
    subject,
    text: `${partnerBrand || AUTH_EMAIL_BRAND}\n\n${intro}\n\nReset password\n${resetUrl}\n\n${expiry} ${notice}`,
    html: renderAuthEmailHtml(subject, `
      <p>${intro}</p>
      <p>${authEmailButton(resetUrl, "Reset password")}</p>
      <p>${expiry} ${notice}</p>
    `, partnerBrand),
  };
}

export function buildVerifyEmailEmail(
  to: string,
  verifyUrl: string,
): EmailPayload {
  const subject = "Verify your email for Nexa Flow";
  const intro = "Confirm your email address to activate your account.";
  const expiry = "This link expires in 24 hours.";
  const notice = "If you didn't sign up, you can ignore this email.";
  return {
    to,
    subject,
    text: `${AUTH_EMAIL_BRAND}\n\n${intro}\n\nVerify email\n${verifyUrl}\n\n${expiry} ${notice}`,
    html: renderAuthEmailHtml(subject, `
      <p>${intro}</p>
      <p>${authEmailButton(verifyUrl, "Verify email")}</p>
      <p>${expiry} ${notice}</p>
    `),
  };
}

// ---------------------------------------------------------------------------
// Operational notification emails. All builders below take the recipient
// + the structured data, return an EmailPayload. The caller decides
// when to fire — usually a service or worker that detected the event.
// ---------------------------------------------------------------------------

// Neutral fallback only — the real value comes from the caller via
// opts.appUrl (resolved from platform settings → WEB_URL env). No
// tenant/brand-specific domain is hardcoded here (T-050).
const DEFAULT_APP_URL = process.env.WEB_URL ?? "http://localhost:3000";

function fmtCredits(n: number): string {
  return n.toLocaleString("en-US");
}

/**
 * Welcome email — fires AFTER email is verified, so the link in this
 * one goes to the login / onboarding page, not back to verification.
 */
export function buildWelcomeEmail(opts: {
  to: string;
  recipientName: string;
  tenantName: string;
  appUrl?: string;
}): EmailPayload {
  const { to, recipientName, tenantName } = opts;
  const appUrl = (opts.appUrl ?? DEFAULT_APP_URL).replace(/\/+$/, "");
  const subject = "Thanks for signing up for Nexa Flow";
  const setupUrl = `${appUrl}/onboarding`;
  const supportUrl = `${appUrl}/dashboard/support`;
  const steps = [
    { label: "Connect WhatsApp Business", url: `${appUrl}/whatsapp-settings` },
    { label: "Import your contacts", url: `${appUrl}/contacts` },
    { label: "Create your first AI agent", url: `${appUrl}/ai-agents` },
  ];
  const textSteps = steps.map(({ label, url }, index) => `${index + 1}. ${label}\n${url}`).join("\n\n");
  const htmlSteps = steps.map(({ label, url }) =>
    `<li style="margin-bottom:6px"><a href="${escapeEmailHtml(url)}" style="color:#047857">${escapeEmailHtml(label)}</a></li>`,
  ).join("");
  return {
    to,
    subject,
    text: `${AUTH_EMAIL_BRAND}\n\nHi ${recipientName},\n\nThanks for signing up. Your ${tenantName} account is ready.\n\n${textSteps}\n\nOpen your setup checklist\n${setupUrl}\n\nNeed help? Open Support.\n${supportUrl}`,
    html: renderAuthEmailHtml(subject, `
      <p>Hi ${escapeEmailHtml(recipientName)},</p>
      <p>Your <strong>${escapeEmailHtml(tenantName)}</strong> account is ready.</p>
      <ol style="padding-left:20px">${htmlSteps}</ol>
      <p>${authEmailButton(setupUrl, "Open setup checklist")}</p>
      <p>Need help? <a href="${escapeEmailHtml(supportUrl)}" style="color:#047857">Open Support</a>.</p>
    `),
  };
}

/**
 * Low-balance alert — fires when Wallet.balanceCredits drops below
 * Wallet.lowBalanceThreshold. Sent at most once per 24 hours per wallet
 * (the caller is responsible for the de-dupe; we don't want this code
 * coupled to a "last alert sent at" column).
 */
export function buildLowBalanceEmail(opts: {
  to: string;
  recipientName: string;
  tenantName: string;
  balanceCredits: number;
  threshold: number;
  isEmpty: boolean;
  appUrl?: string;
}): EmailPayload {
  const { to, recipientName, tenantName, balanceCredits, threshold, isEmpty } =
    opts;
  const APP_URL = opts.appUrl ?? DEFAULT_APP_URL;
  const urgency = isEmpty
    ? "Sending is blocked until you recharge"
    : `You'll hit zero soon at the current send rate`;
  return {
    to,
    subject: isEmpty
      ? `[Action needed] ${tenantName} wallet is empty`
      : `[Heads up] ${tenantName} wallet is low`,
    text: `Hi ${recipientName},\n\n${tenantName} wallet balance is ${fmtCredits(balanceCredits)} credits (threshold ${fmtCredits(threshold)}).\n\n${urgency}.\n\nRecharge: ${APP_URL}/wallets\n\n— NexaFlow`,
    html: `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#111827;max-width:560px">
        <h2 style="margin:0 0 8px;color:${isEmpty ? "#b91c1c" : "#b45309"}">
          ${isEmpty ? "Wallet is empty" : "Wallet running low"}
        </h2>
        <p>Hi ${recipientName},</p>
        <p>
          <strong>${tenantName}</strong> balance:
          <code style="background:#f3f4f6;padding:2px 6px;border-radius:4px">${fmtCredits(balanceCredits)} credits</code>
          (threshold ${fmtCredits(threshold)}).
        </p>
        <p>${urgency}.</p>
        <p><a href="${APP_URL}/wallets" style="display:inline-block;background:#b45309;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none">Recharge wallet</a></p>
      </div>
    `,
  };
}

/**
 * Agent-disabled notification — fires when an AI agent that was
 * answering inbound DMs gets disabled (either by an operator or by
 * the platform after persistent LLM failures). Lets a sleeping admin
 * know inbound traffic might be unattended.
 */
export function buildAgentDisabledEmail(opts: {
  to: string;
  recipientName: string;
  tenantName: string;
  agentName: string;
  reason: string;
  appUrl?: string;
}): EmailPayload {
  const { to, recipientName, tenantName, agentName, reason } = opts;
  const APP_URL = opts.appUrl ?? DEFAULT_APP_URL;
  return {
    to,
    subject: `[${tenantName}] AI agent "${agentName}" is disabled`,
    text: `Hi ${recipientName},\n\nThe AI agent "${agentName}" is no longer answering inbound conversations.\n\nReason: ${reason}\n\nReview + re-enable: ${APP_URL}/ai-agents\n\n— NexaFlow`,
    html: `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#111827;max-width:560px">
        <h2 style="margin:0 0 8px;color:#b45309">AI agent disabled</h2>
        <p>Hi ${recipientName},</p>
        <p>The AI agent <strong>${agentName}</strong> in <strong>${tenantName}</strong> is no longer answering inbound conversations.</p>
        <p><strong>Reason:</strong> ${reason}</p>
        <p>Customers messaging you will get the fallback behavior configured on the agent (escalate to human / send template / silent).</p>
        <p><a href="${APP_URL}/ai-agents" style="display:inline-block;background:#b45309;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none">Review agents</a></p>
      </div>
    `,
  };
}
