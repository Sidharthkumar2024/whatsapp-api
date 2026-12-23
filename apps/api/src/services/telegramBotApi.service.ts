import { z } from "zod";
import { requestPublicUrl } from "./flow/flowHttp";

const API = "https://api.telegram.org";
const RESPONSE_LIMIT = 128 * 1024;
const MAX_ID = 4_503_599_627_370_495;
export const TELEGRAM_ALLOWED_UPDATES = ["message", "edited_message", "channel_post", "edited_channel_post", "my_chat_member"] as const;
export type TelegramRequestGuard = () => Promise<void>;
export type TelegramCredentials = { token: string; botId: string };
export type TelegramResult<T> =
  | { status: "accepted"; attempted: true; value: T }
  | { status: "rejected"; attempted: boolean; reason: "INVALID_INPUT" | "GUARD_BLOCKED" | "NOT_STARTED" | "PROVIDER_REJECTED" | "RATE_LIMITED"; message: string; errorCode?: number; retryAfterSeconds?: number }
  | { status: "unknown"; attempted: true; message: string };

export type TelegramBotIdentity = { botId: string; username: string | null; name: string };
export type TelegramWebhookInfo = { configured: boolean; matchesExpectedUrl: boolean | null; pendingUpdateCount: number; hasCustomCertificate: boolean; lastErrorAt: number | null; hasLastError: boolean };
export type TelegramMessageReceipt = { botId: string; chatId: string; messageId: string; date: number };

function decimalId(value: unknown, positive = false): string | null {
  const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof text !== "string" || !/^-?[1-9][0-9]{0,15}$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) && Math.abs(number) <= MAX_ID && (!positive || number > 0) ? text : null;
}
function tokenBotId(token: string): string | null {
  if (typeof token !== "string") return null;
  const match = /^([1-9][0-9]{0,15}):[A-Za-z0-9_-]{8,256}$/.exec(token);
  return match ? decimalId(match[1], true) : null;
}
const invalid = (): TelegramResult<never> => ({ status: "rejected", attempted: false, reason: "INVALID_INPUT", message: "Review the Telegram bot, destination and request settings." });
const unknown = (): TelegramResult<never> => ({ status: "unknown", attempted: true, message: "Telegram did not confirm this request. Check the bot or conversation before trying again; automatic resend is blocked." });

type Method = "getMe" | "getWebhookInfo" | "setWebhook" | "deleteWebhook" | "sendMessage";
const envelopeSchema = z.object({ ok: z.boolean(), result: z.unknown().optional(), error_code: z.number().int().optional(), parameters: z.object({ retry_after: z.unknown().optional() }).optional() });

/** No caller-supplied URL/method, raw provider errors, retries or secret logging. */
async function invoke<T>(token: string, method: Method, body: Record<string, unknown> | null, schema: z.ZodType<T>, beforeRequest?: TelegramRequestGuard): Promise<TelegramResult<T>> {
  if (!tokenBotId(token)) return invalid();
  let attempted = false, guardBlocked = false;
  try {
    const response = await requestPublicUrl(`${API}/bot${token}/${method}`, {
      method: body === null ? "GET" : "POST", headers: { "Content-Type": "application/json" },
      ...(body !== null && { body: JSON.stringify(body) }),
      httpsOnly: true, maxResponseBytes: RESPONSE_LIMIT, signal: AbortSignal.timeout(15_000),
      beforeRequest: async () => {
        try { await beforeRequest?.(); } catch { guardBlocked = true; throw new Error("Telegram request stopped."); }
        attempted = true;
      },
    });
    // The pinned transport must have executed the post-DNS guard boundary.
    if (!attempted) return { status: "rejected", attempted: false, reason: "NOT_STARTED", message: "Telegram request did not start. Recheck the connection before trying again." };
    if (response.body === null || Buffer.byteLength(response.body) > RESPONSE_LIMIT) return unknown();
    let parsed: unknown;
    try { parsed = JSON.parse(response.body); } catch { return unknown(); }
    const envelope = envelopeSchema.safeParse(parsed);
    if (!envelope.success) return unknown();
    if (response.status >= 200 && response.status < 300 && envelope.data.ok) {
      const result = schema.safeParse(envelope.data.result);
      return result.success ? { status: "accepted", attempted: true, value: result.data } : unknown();
    }
    const code = envelope.data.error_code;
    if (!envelope.data.ok && code === response.status && code >= 400 && code < 500 && code !== 408) {
      if (code === 429) {
        const retry = envelope.data.parameters?.retry_after;
        // Never shorten an excessive provider delay into an earlier retry.
        const delay = typeof retry === "number" && Number.isSafeInteger(retry) && retry >= 1 && retry <= 86_400 ? retry : undefined;
        return { status: "rejected", attempted: true, reason: "RATE_LIMITED", errorCode: code,
          ...(delay !== undefined && { retryAfterSeconds: delay }), message: "Telegram rate-limited this request. Wait for the provider delay before a separately authorized retry." };
      }
      return { status: "rejected", attempted: true, reason: "PROVIDER_REJECTED", errorCode: code, message: "Telegram rejected this request. Review the bot access, destination and content." };
    }
    return unknown();
  } catch {
    if (guardBlocked) return { status: "rejected", attempted: false, reason: "GUARD_BLOCKED", message: "Telegram access or request ownership changed before dispatch." };
    return attempted ? unknown() : { status: "rejected", attempted: false, reason: "NOT_STARTED", message: "Telegram request did not start. Recheck the connection before trying again." };
  }
}

const botSchema = z.object({ id: z.number().int().safe().positive(), is_bot: z.literal(true), first_name: z.string().max(512), username: z.string().max(64).optional() });
export async function telegramGetMe(token: string, beforeRequest?: TelegramRequestGuard): Promise<TelegramResult<TelegramBotIdentity>> {
  const botId = tokenBotId(token); if (!botId) return invalid();
  return invoke(token, "getMe", null, botSchema.refine(bot => decimalId(bot.id, true) === botId).transform(bot => ({ botId, username: bot.username ?? null, name: bot.first_name })), beforeRequest);
}

function validCredentials(credentials: TelegramCredentials): boolean {
  return decimalId(credentials.botId, true) === credentials.botId && tokenBotId(credentials.token) === credentials.botId;
}
function webhookUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return raw.length <= 2048 && url.protocol === "https:" && !url.username && !url.password && !url.hash && !url.search ? url.href : null;
  } catch { return null; }
}

const webhookSchema = z.object({ url: z.string().max(4096), pending_update_count: z.number().int().nonnegative().safe(), has_custom_certificate: z.boolean(), last_error_date: z.number().int().nonnegative().safe().optional(), last_error_message: z.string().optional() });
/** URL comparison is internal; callers receive neither URL nor raw errors. */
export async function telegramGetWebhookInfo(credentials: TelegramCredentials, expectedUrl?: string, beforeRequest?: TelegramRequestGuard): Promise<TelegramResult<TelegramWebhookInfo>> {
  if (!validCredentials(credentials) || expectedUrl !== undefined && !webhookUrl(expectedUrl)) return invalid();
  return invoke(credentials.token, "getWebhookInfo", null, webhookSchema.transform(info => ({
    configured: info.url !== "", matchesExpectedUrl: expectedUrl === undefined ? null : info.url === webhookUrl(expectedUrl),
    pendingUpdateCount: info.pending_update_count, hasCustomCertificate: info.has_custom_certificate,
    lastErrorAt: info.last_error_date ?? null, hasLastError: Boolean(info.last_error_message),
  })), beforeRequest);
}

/** Setup service must authorize the target and review a foreign existing webhook. */
export async function telegramSetWebhook(credentials: TelegramCredentials, input: { url: string; secretToken: string }, beforeRequest: TelegramRequestGuard): Promise<TelegramResult<{ configured: true }>> {
  const url = webhookUrl(input.url);
  if (!validCredentials(credentials) || !url || typeof input.secretToken !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(input.secretToken) || typeof beforeRequest !== "function") return invalid();
  return invoke(credentials.token, "setWebhook", { url, secret_token: input.secretToken, drop_pending_updates: false, allowed_updates: TELEGRAM_ALLOWED_UPDATES }, z.literal(true).transform(() => ({ configured: true as const })), beforeRequest);
}
export async function telegramDeleteWebhook(credentials: TelegramCredentials, beforeRequest: TelegramRequestGuard): Promise<TelegramResult<{ configured: false }>> {
  if (!validCredentials(credentials) || typeof beforeRequest !== "function") return invalid();
  return invoke(credentials.token, "deleteWebhook", { drop_pending_updates: false }, z.literal(true).transform(() => ({ configured: false as const })), beforeRequest);
}

const messageSchema = z.object({ message_id: z.number().int().positive().safe(), date: z.number().int().nonnegative().safe(), text: z.string(),
  chat: z.object({ id: z.number().int().safe(), type: z.enum(["private", "group", "supergroup", "channel"]) }),
  from: z.object({ id: z.number().int().safe().positive(), is_bot: z.literal(true) }).optional(),
});
/** Only an already verified numeric destination; the service guard owns authorization. */
export async function telegramSendMessage(credentials: TelegramCredentials, input: { chatId: string; text: string }, beforeRequest: TelegramRequestGuard): Promise<TelegramResult<TelegramMessageReceipt>> {
  if (!validCredentials(credentials) || typeof input.chatId !== "string" || decimalId(input.chatId) !== input.chatId || typeof input.text !== "string" || !input.text.trim() || input.text.length > 4096 || typeof beforeRequest !== "function") return invalid();
  const schema = messageSchema.refine(message => decimalId(message.chat.id) === input.chatId && message.text === input.text &&
    (message.from ? decimalId(message.from.id, true) === credentials.botId : message.chat.type === "channel"))
    .transform(message => ({ botId: credentials.botId, chatId: input.chatId, messageId: String(message.message_id), date: message.date }));
  return invoke(credentials.token, "sendMessage", { chat_id: input.chatId, text: input.text }, schema, beforeRequest);
}
