// =====================================================================
// Incoming webhook → WhatsApp template (ADR-082).
//
// A business creates an incoming webhook that sends one approved template.
// Tools like Zapier, Make, Pabbly or n8n POST JSON to
//   /webhooks/integrations/incoming/:integrationId
// with the secret token in "X-Webhook-Token" (or "Authorization: Bearer").
// The token is shown once; only its SHA-256 hash is kept in the config.
//
// Field mapping uses dot paths into the JSON (e.g. "customer.phone").
// Sending goes through sendTemplateToPhone, so opt-out, compliance, wallet
// and throttle checks apply and the wallet is debited only after WhatsApp
// accepts. An "Idempotency-Key" header (or a mapped id field) makes a
// repeated delivery send once.
// =====================================================================
import crypto from "node:crypto";
import { prisma, IntegrationProvider, IntegrationStatus, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, TemplateStatus } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";
import { bodyOnlyTemplateHeaderError, variableNumbers } from "./whatsappTemplate.service";

export const MAX_INCOMING_WEBHOOKS = 25;
const MAX_EVENTS_KEPT = 200;
const DEDUPE_SECONDS = 24 * 60 * 60;

export interface IncomingWebhookConfig {
  templateId: string;
  phonePath: string;
  namePath?: string | null;
  paramPaths: string[];
  idPath?: string | null;
  tokenHash: string;
  tokenHint: string; // last 4 characters, to recognise it
}

const PATH = /^[A-Za-z0-9_$-]+(\.[A-Za-z0-9_$-]+|\[\d+\])*$/;

/** Pure: is this a usable dot path like "customer.phone" or "items[0].name"? */
export function validPath(path: string): boolean {
  return path.length <= 120 && PATH.test(path);
}

/** Pure: read a value at a dot path; numbers become text; objects are ignored. */
export function readPath(payload: unknown, path: string): string | null {
  let cur: unknown = payload;
  for (const part of path.replace(/\[(\d+)\]/g, ".$1").split(".")) {
    if (cur === null || typeof cur !== "object") return null;
    cur = (cur as Record<string, unknown>)[part];
  }
  if (typeof cur === "string") return cur.trim() || null;
  if (typeof cur === "number" || typeof cur === "boolean") return String(cur);
  return null;
}

export function maskPhoneForLog(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length < 6 ? "•••" : `+${"•".repeat(digits.length - 4)}${digits.slice(-4)}`;
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function newToken(): string {
  return `iwh_${crypto.randomBytes(24).toString("base64url")}`;
}

/** Constant-time check of a presented token against the stored hash. */
export function tokenMatches(presented: string | null | undefined, storedHash: string): boolean {
  if (!presented || presented.length > 200) return false;
  const a = Buffer.from(hashToken(presented), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function checkTemplate(tenantId: string, templateId: string, paramCount: number) {
  const template = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, tenantId },
    select: { id: true, name: true, language: true, status: true, bodyText: true, templateType: true, headerType: true },
  });
  if (!template) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Template not found.");
  if (template.status !== TemplateStatus.APPROVED) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a template approved by Meta.");
  if (template.templateType === "LIMITED_TIME_OFFER") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Limited-time offers can only be sent from broadcasts.");
  const unsupportedHeader = bodyOnlyTemplateHeaderError(template.headerType);
  if (unsupportedHeader) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, unsupportedHeader);
  const needed = variableNumbers(template.bodyText).length;
  if (needed !== paramCount) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `This template has ${needed} variable${needed === 1 ? "" : "s"}; map a field for each.`);
  }
  return template;
}

export interface IncomingWebhookInput {
  label: string;
  templateId: string;
  phonePath: string;
  namePath?: string | null;
  paramPaths: string[];
  idPath?: string | null;
}

function cleanInput(input: IncomingWebhookInput) {
  const paths = [input.phonePath, ...(input.namePath ? [input.namePath] : []), ...(input.idPath ? [input.idPath] : []), ...input.paramPaths];
  const bad = paths.find((p) => !validPath(p));
  if (bad) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `"${bad}" isn't a valid field path. Use dots, e.g. customer.phone.`);
  return { ...input, label: input.label.trim().slice(0, 120), namePath: input.namePath || null, idPath: input.idPath || null };
}

function view(row: { id: string; label: string; status: string; config: Prisma.JsonValue; createdAt: Date; lastSyncedAt: Date | null; error: string | null }, apiBase: string) {
  const c = row.config as unknown as IncomingWebhookConfig;
  return {
    id: row.id, label: row.label, status: row.status, createdAt: row.createdAt, lastDeliveryAt: row.lastSyncedAt, lastError: row.error,
    url: `${apiBase}/webhooks/integrations/incoming/${row.id}`,
    templateId: c.templateId, phonePath: c.phonePath, namePath: c.namePath ?? null, paramPaths: c.paramPaths ?? [], idPath: c.idPath ?? null,
    tokenHint: c.tokenHint,
  };
}

export async function listIncomingWebhooks(tenantId: string, apiBase: string) {
  const rows = await prisma.integration.findMany({
    where: { tenantId, provider: IntegrationProvider.INCOMING_WEBHOOK },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => view(r, apiBase));
}

export async function createIncomingWebhook(tenantId: string, userId: string, input: IncomingWebhookInput, apiBase: string) {
  const clean = cleanInput(input);
  const count = await prisma.integration.count({ where: { tenantId, provider: IntegrationProvider.INCOMING_WEBHOOK } });
  if (count >= MAX_INCOMING_WEBHOOKS) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `You can have up to ${MAX_INCOMING_WEBHOOKS} incoming webhooks.`);
  await checkTemplate(tenantId, clean.templateId, clean.paramPaths.length);
  const token = newToken();
  const config: IncomingWebhookConfig = {
    templateId: clean.templateId, phonePath: clean.phonePath, namePath: clean.namePath, paramPaths: clean.paramPaths, idPath: clean.idPath,
    tokenHash: hashToken(token), tokenHint: token.slice(-4),
  };
  const row = await prisma.integration.create({
    data: {
      tenantId, provider: IntegrationProvider.INCOMING_WEBHOOK, label: clean.label, config: config as unknown as Prisma.InputJsonValue,
      authMethod: "TOKEN", syncMode: "INBOUND", createdByUserId: userId,
    },
  });
  return { webhook: view(row, apiBase), token };
}

async function ownWebhook(tenantId: string, id: string) {
  const row = await prisma.integration.findFirst({ where: { id, tenantId, provider: IntegrationProvider.INCOMING_WEBHOOK } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Incoming webhook not found.");
  return row;
}

export async function updateIncomingWebhook(tenantId: string, id: string, input: IncomingWebhookInput & { enabled?: boolean }, apiBase: string) {
  const row = await ownWebhook(tenantId, id);
  const clean = cleanInput(input);
  await checkTemplate(tenantId, clean.templateId, clean.paramPaths.length);
  const old = row.config as unknown as IncomingWebhookConfig;
  const config: IncomingWebhookConfig = { ...old, templateId: clean.templateId, phonePath: clean.phonePath, namePath: clean.namePath, paramPaths: clean.paramPaths, idPath: clean.idPath };
  const updated = await prisma.integration.update({
    where: { id: row.id },
    data: {
      label: clean.label, config: config as unknown as Prisma.InputJsonValue,
      ...(input.enabled === undefined ? {} : { status: input.enabled ? IntegrationStatus.CONNECTED : IntegrationStatus.DISABLED }),
    },
  });
  return view(updated, apiBase);
}

/** New token; the old one stops working immediately. */
export async function rotateIncomingWebhookToken(tenantId: string, id: string) {
  const row = await ownWebhook(tenantId, id);
  const token = newToken();
  const config = { ...(row.config as unknown as IncomingWebhookConfig), tokenHash: hashToken(token), tokenHint: token.slice(-4) };
  await prisma.integration.update({ where: { id: row.id }, data: { config: config as unknown as Prisma.InputJsonValue } });
  return { token };
}

export async function deleteIncomingWebhook(tenantId: string, id: string) {
  const row = await ownWebhook(tenantId, id);
  await prisma.$transaction([
    prisma.incomingWebhookEvent.deleteMany({ where: { tenantId, integrationId: row.id } }),
    prisma.integration.delete({ where: { id: row.id } }),
  ]);
}

export async function listIncomingWebhookEvents(tenantId: string, id: string) {
  await ownWebhook(tenantId, id);
  return prisma.incomingWebhookEvent.findMany({ where: { tenantId, integrationId: id }, orderBy: { createdAt: "desc" }, take: 50 });
}

// ---------------------------------------------------------------- deliveries

export interface DeliveryResult {
  status: number;
  body: { success: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } };
}

async function logEvent(args: { tenantId: string; integrationId: string; ok: boolean; outcome: string; phone?: string | null; messageId?: string | null; detail?: string | null }) {
  try {
    await prisma.incomingWebhookEvent.create({
      data: { ...args, phone: maskPhoneForLog(args.phone ?? null), detail: args.detail?.slice(0, 300) ?? null },
    });
    await prisma.integration.update({ where: { id: args.integrationId }, data: { lastSyncedAt: new Date(), error: args.ok ? null : args.detail?.slice(0, 300) ?? args.outcome } });
    const old = await prisma.incomingWebhookEvent.findMany({ where: { integrationId: args.integrationId }, orderBy: { createdAt: "desc" }, skip: MAX_EVENTS_KEPT, select: { id: true } });
    if (old.length) await prisma.incomingWebhookEvent.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  } catch (err) {
    console.warn("[incoming-webhook] log failed", err instanceof Error ? err.message : err);
  }
}

const fail = (status: number, code: string, message: string): DeliveryResult => ({ status, body: { success: false, error: { code, message } } });

/**
 * Handle one delivery. Never throws: returns the HTTP status and body for
 * the caller, so tools like Zapier show the reason on failure.
 */
export async function handleIncomingDelivery(args: {
  integrationId: string;
  token: string | null;
  idempotencyKey: string | null;
  payload: unknown;
  send: (input: { tenantId: string; phoneNumber: string; templateName: string; languageCode: string; bodyParams: string[]; contactName?: string; reason: string }) => Promise<{ messageId: string }>;
}): Promise<DeliveryResult> {
  const row = await prisma.integration.findFirst({
    where: { id: args.integrationId, provider: IntegrationProvider.INCOMING_WEBHOOK },
    select: { id: true, tenantId: true, label: true, status: true, config: true, tenant: { select: { status: true } } },
  });
  const config = row?.config as unknown as IncomingWebhookConfig | undefined;
  // Same answer for unknown webhook and wrong token, so ids can't be probed.
  if (!row || !config?.tokenHash || !tokenMatches(args.token, config.tokenHash)) return fail(401, "UNAUTHORIZED", "Invalid webhook token.");
  if (row.status !== IntegrationStatus.CONNECTED || row.tenant.status !== "ACTIVE") return fail(403, "FORBIDDEN", "This webhook is turned off.");

  const base = { tenantId: row.tenantId, integrationId: row.id };
  const phone = readPath(args.payload, config.phonePath);
  if (!phone) {
    await logEvent({ ...base, ok: false, outcome: "invalid_payload", detail: `No phone number at "${config.phonePath}".` });
    return fail(422, "INVALID_PAYLOAD", `No phone number at "${config.phonePath}".`);
  }
  const params = config.paramPaths.map((p) => readPath(args.payload, p));
  const missing = config.paramPaths.filter((_, i) => !params[i]);
  if (missing.length) {
    await logEvent({ ...base, ok: false, outcome: "invalid_payload", phone, detail: `Missing values at: ${missing.join(", ")}.` });
    return fail(422, "INVALID_PAYLOAD", `Missing values at: ${missing.join(", ")}.`);
  }

  const dedupeId = args.idempotencyKey?.trim().slice(0, 200) || (config.idPath ? readPath(args.payload, config.idPath) : null);
  let dedupeKey: string | null = null;
  if (dedupeId) {
    dedupeKey = `incoming-webhook:${row.id}:${hashToken(dedupeId)}`;
    const r = await getRedis();
    const first = await r.set(dedupeKey, "1", { NX: true, EX: DEDUPE_SECONDS });
    if (!first) {
      await logEvent({ ...base, ok: true, outcome: "duplicate", phone, detail: "Already received; not sent again." });
      return { status: 200, body: { success: true, data: { duplicate: true } } };
    }
  }

  const template = await prisma.whatsAppTemplate.findFirst({ where: { id: config.templateId, tenantId: row.tenantId }, select: { name: true, language: true, status: true, headerType: true } });
  const unsupportedHeader = bodyOnlyTemplateHeaderError(template?.headerType);
  if (!template || template.status !== TemplateStatus.APPROVED || unsupportedHeader) {
    const detail = unsupportedHeader ?? "The template is missing or no longer approved.";
    if (dedupeKey) await (await getRedis()).del(dedupeKey);
    await logEvent({ ...base, ok: false, outcome: "not_sent", phone, detail });
    return fail(409, "TEMPLATE_UNAVAILABLE", detail);
  }

  try {
    const sent = await args.send({
      tenantId: row.tenantId,
      phoneNumber: phone,
      templateName: template.name,
      languageCode: template.language,
      bodyParams: params as string[],
      contactName: config.namePath ? readPath(args.payload, config.namePath) ?? undefined : undefined,
      reason: `Incoming webhook: ${row.label}`.slice(0, 200),
    });
    await logEvent({ ...base, ok: true, outcome: "sent", phone, messageId: sent.messageId });
    return { status: 200, body: { success: true, data: { sent: true, messageId: sent.messageId } } };
  } catch (err) {
    // Allow a retry of this delivery after a failure.
    if (dedupeKey) await (await getRedis()).del(dedupeKey).catch(() => undefined);
    const message = err instanceof Error ? err.message : "Sending failed.";
    const status = err instanceof ApiError ? err.statusCode : 502;
    const outcome = /opted out/i.test(message) ? "opted_out" : "not_sent";
    await logEvent({ ...base, ok: false, outcome, phone, detail: message });
    return fail(status, err instanceof ApiError ? String(err.code) : "SEND_FAILED", message);
  }
}
