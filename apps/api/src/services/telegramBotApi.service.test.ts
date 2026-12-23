import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ request: vi.fn(), dns: vi.fn(), opened: vi.fn() }));
vi.mock("./flow/flowHttp", () => ({ requestPublicUrl: m.request }));
import { TELEGRAM_ALLOWED_UPDATES, telegramDeleteWebhook, telegramGetMe, telegramGetWebhookInfo, telegramSendMessage, telegramSetWebhook, type TelegramRequestGuard } from "./telegramBotApi.service";

const token = "123456:fixtureOnlyToken_abcdefghijk";
const credentials = { token, botId: "123456" };
const secret = "fixtureWebhookSecret_0123456789";
const target = "https://api.example.test/api/v1/public/telegram/fixture-opaque-key";
const guard = vi.fn(async () => undefined);
const message = (overrides: Record<string, unknown> = {}) => ({ message_id: 71, date: 1_796_342_400, text: "Hello <customer>", chat: { id: 987654, type: "private" }, from: { id: 123456, is_bot: true }, ...overrides });

type Options = { beforeRequest?: TelegramRequestGuard; body?: string; method: string; headers: Record<string, string>; signal: AbortSignal; maxResponseBytes: number; httpsOnly: boolean };
function respond(result: unknown, status = 200) {
  raw({ status, body: JSON.stringify({ ok: true, result }) });
}
function raw(response: { status: number; body: string | null }) {
  m.request.mockImplementation(async (_url: string, options: Options) => {
    m.dns(); await options.beforeRequest?.(); m.opened(); return response;
  });
}
function noSecrets(value: unknown) {
  const text = JSON.stringify(value);
  for (const privateValue of [token, secret, "CANARY_PRIVATE_PROVIDER", "CANARY_RAW_BODY"]) expect(text).not.toContain(privateValue);
}
beforeEach(() => {
  vi.clearAllMocks(); guard.mockResolvedValue(undefined);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected unbounded network")));
  respond({ id: 123456, is_bot: true, first_name: "Fixture bot", username: "fixture_bot", privateExtra: "CANARY_PRIVATE_PROVIDER" });
});
afterEach(() => { expect(fetch).not.toHaveBeenCalled(); vi.unstubAllGlobals(); });

it("gets the exact token-bound bot through pinned bounded HTTPS and returns only safe identity", async () => {
  const result = await telegramGetMe(token, guard);
  expect(result).toEqual({ status: "accepted", attempted: true, value: { botId: "123456", username: "fixture_bot", name: "Fixture bot" } }); noSecrets(result);
  expect(m.request).toHaveBeenCalledExactlyOnceWith(`https://api.telegram.org/bot${token}/getMe`, expect.objectContaining({ method: "GET", httpsOnly: true, maxResponseBytes: 128 * 1024, signal: expect.any(AbortSignal), beforeRequest: expect.any(Function) }));
  expect(m.request.mock.calls[0][1]).not.toHaveProperty("redirect");
  expect(m.dns).toHaveBeenCalledBefore(guard); expect(guard).toHaveBeenCalledBefore(m.opened);
});
it.each([{ id: 999, is_bot: true, first_name: "Wrong bot" }, { id: 123456, is_bot: false, first_name: "User" }, { id: 9007199254740992, is_bot: true, first_name: "Unsafe ID" }])("does not confirm a malformed or foreign bot %j", async bot => {
  respond(bot); expect(await telegramGetMe(token, guard)).toMatchObject({ status: "unknown", attempted: true }); expect(m.request).toHaveBeenCalledOnce();
});

it("exposes webhook ownership comparison and safe health without its URL/error body", async () => {
  respond({ url: target, pending_update_count: 3, has_custom_certificate: false, last_error_date: 123, last_error_message: `CANARY_PRIVATE_PROVIDER ${token}`, secret_token: secret });
  const result = await telegramGetWebhookInfo(credentials, target, guard); noSecrets(result);
  expect(result).toEqual({ status: "accepted", attempted: true, value: { configured: true, matchesExpectedUrl: true, pendingUpdateCount: 3, hasCustomCertificate: false, lastErrorAt: 123, hasLastError: true } });
  expect(JSON.stringify(result)).not.toContain(target);
});
it("distinguishes another existing webhook and no webhook without returning either destination", async () => {
  respond({ url: "https://another.example.test/private-path", pending_update_count: 0, has_custom_certificate: false });
  expect(await telegramGetWebhookInfo(credentials, target, guard)).toMatchObject({ status: "accepted", value: { configured: true, matchesExpectedUrl: false } });
  respond({ url: "", pending_update_count: 0, has_custom_certificate: false });
  expect(await telegramGetWebhookInfo(credentials)).toMatchObject({ status: "accepted", value: { configured: false, matchesExpectedUrl: null } });
});
it("sets only the explicit webhook fields and preserves pending updates without exposing its secret", async () => {
  respond(true); const result = await telegramSetWebhook(credentials, { url: target, secretToken: secret }, guard); noSecrets(result);
  expect(result).toEqual({ status: "accepted", attempted: true, value: { configured: true } });
  expect(m.request.mock.calls[0][0]).toBe(`https://api.telegram.org/bot${token}/setWebhook`);
  expect(JSON.parse(m.request.mock.calls[0][1].body)).toEqual({ url: target, secret_token: secret, drop_pending_updates: false, allowed_updates: TELEGRAM_ALLOWED_UPDATES });
});
it("deletes only this bot's webhook and keeps pending updates", async () => {
  respond(true); expect(await telegramDeleteWebhook(credentials, guard)).toEqual({ status: "accepted", attempted: true, value: { configured: false } });
  expect(m.request.mock.calls[0][0]).toBe(`https://api.telegram.org/bot${token}/deleteWebhook`);
  expect(JSON.parse(m.request.mock.calls[0][1].body)).toEqual({ drop_pending_updates: false });
});
it.each(["http://api.example.test/hook", "https://user:password@api.example.test/hook", "https://api.example.test/hook?secret=token", "https://api.example.test/hook#fragment"])("rejects malformed webhook configuration before any request: %s", async url => {
  expect(await telegramSetWebhook(credentials, { url, secretToken: secret }, guard)).toMatchObject({ status: "rejected", attempted: false }); expect(m.request).not.toHaveBeenCalled();
});
it.each(["", "has space", "invalid!", "a".repeat(257), null, 123])("rejects unsupported webhook secret without echoing it", async secretToken => {
  const result = await telegramSetWebhook(credentials, { url: target, secretToken: secretToken as string }, guard); expect(result).toMatchObject({ status: "rejected", attempted: false }); expect(m.request).not.toHaveBeenCalled(); noSecrets(result);
});

it("sends only plain text to the exact decimal destination and confirms its provider receipt", async () => {
  respond(message());
  const result = await telegramSendMessage(credentials, { chatId: "987654", text: "Hello <customer>", parse_mode: "HTML", allow_paid_broadcast: true } as { chatId: string; text: string }, guard);
  expect(result).toEqual({ status: "accepted", attempted: true, value: { botId: "123456", chatId: "987654", messageId: "71", date: 1_796_342_400 } });
  expect(m.request.mock.calls[0][0]).toBe(`https://api.telegram.org/bot${token}/sendMessage`);
  expect(JSON.parse(m.request.mock.calls[0][1].body)).toEqual({ chat_id: "987654", text: "Hello <customer>" });
  expect(m.request).toHaveBeenCalledOnce(); expect(guard).toHaveBeenCalledOnce(); noSecrets(result);
});
it.each(["group", "supergroup", "channel"])("keeps negative %s destination IDs exact", async type => {
  respond(message({ chat: { id: -1001234567890, type }, ...(type === "channel" && { from: undefined }) }));
  expect(await telegramSendMessage(credentials, { chatId: "-1001234567890", text: "Hello <customer>" }, guard)).toMatchObject({ status: "accepted", value: { chatId: "-1001234567890" } });
});
it.each(["@username", "https://evil.example", "01", "+123", "1e6", "0", "-0", "4503599627370496", "9007199254740993"])("does not accept an unverified/noncanonical destination %s", async chatId => {
  expect(await telegramSendMessage(credentials, { chatId, text: "Hello" }, guard)).toMatchObject({ status: "rejected", attempted: false }); expect(m.request).not.toHaveBeenCalled();
});
it.each(["", "   ", "a".repeat(4097), null, 123])("rejects empty, non-text or excessive text before provider access", async text => {
  expect(await telegramSendMessage(credentials, { chatId: "987654", text: text as string }, guard)).toMatchObject({ status: "rejected", attempted: false }); expect(m.request).not.toHaveBeenCalled();
});
it.each([{ chat: { id: 999, type: "private" } }, { from: { id: 999, is_bot: true } }, { from: undefined }, { message_id: 0 }, { message_id: 9007199254740992 }, { text: "A different intent" }])("does not mark malformed/foreign message receipts SENT: %j", async patch => {
  respond(message(patch)); expect(await telegramSendMessage(credentials, { chatId: "987654", text: "Hello <customer>" }, guard)).toMatchObject({ status: "unknown", attempted: true }); expect(m.request).toHaveBeenCalledOnce();
});
it.each(["123456:fixture/token", "https://evil.example/bot", "123456:fixture?escape", "0:fixtureToken_abcdef"])("rejects path/token injection without a request %s", async invalidToken => {
  expect(await telegramGetMe(invalidToken, guard)).toMatchObject({ status: "rejected", attempted: false }); expect(m.request).not.toHaveBeenCalled();
});
it("does not send through a token belonging to a different configured bot", async () => {
  expect(await telegramSendMessage({ token, botId: "999" }, { chatId: "987654", text: "Hello" }, guard)).toMatchObject({ status: "rejected", attempted: false }); expect(m.request).not.toHaveBeenCalled();
});
it("requires a write guard and stops after DNS if current access or claim changed", async () => {
  const absent = undefined as unknown as TelegramRequestGuard;
  expect(await telegramSendMessage(credentials, { chatId: "987654", text: "Hello" }, absent)).toMatchObject({ status: "rejected", attempted: false });
  expect(await telegramSetWebhook(credentials, { url: target, secretToken: secret }, absent)).toMatchObject({ status: "rejected", attempted: false });
  expect(await telegramDeleteWebhook(credentials, absent)).toMatchObject({ status: "rejected", attempted: false });
  expect(m.request).not.toHaveBeenCalled();
  guard.mockRejectedValue(new Error(`private claim failure ${token}`));
  const result = await telegramSendMessage(credentials, { chatId: "987654", text: "Hello" }, guard);
  expect(result).toMatchObject({ status: "rejected", reason: "GUARD_BLOCKED", attempted: false }); expect(m.opened).not.toHaveBeenCalled(); noSecrets(result);
});
it("fails closed when the transport does not execute the required guard boundary", async () => {
  m.request.mockResolvedValue({ status: 200, body: JSON.stringify({ ok: true, result: message() }) });
  expect(await telegramSendMessage(credentials, { chatId: "987654", text: "Hello <customer>" }, guard)).toMatchObject({ status: "rejected", attempted: false, reason: "NOT_STARTED" });
});
it("distinguishes pre-request failure from ambiguous post-open failure and never retries", async () => {
  m.request.mockRejectedValueOnce(new Error(`DNS failure ${token}`));
  const first = await telegramSendMessage(credentials, { chatId: "987654", text: "Hello" }, guard);
  expect(first).toMatchObject({ status: "rejected", attempted: false, reason: "NOT_STARTED" }); noSecrets(first);
  m.request.mockImplementationOnce(async (_url: string, options: Options) => { await options.beforeRequest?.(); throw new Error(`Timeout or redirect ${token}`); });
  const second = await telegramSendMessage(credentials, { chatId: "987654", text: "Hello" }, guard);
  expect(second).toMatchObject({ status: "unknown", attempted: true }); noSecrets(second); expect(m.request).toHaveBeenCalledTimes(2);
});
it.each([
  { label: "non-JSON", status: 200, body: "CANARY_RAW_BODY" }, { label: "missing/oversized", status: 200, body: null }, { label: "response cap", status: 200, body: "a".repeat(128 * 1024 + 1) },
  { label: "server failure", status: 500, body: '{"ok":false,"error_code":500,"description":"CANARY_RAW_BODY"}' },
  { label: "timeout", status: 408, body: '{"ok":false,"error_code":408}' }, { label: "inconsistent error", status: 200, body: '{"ok":false,"error_code":400}' },
  { label: "redirect", status: 302, body: '{"ok":true,"result":true}' },
])("keeps ambiguous/malformed/oversized/redirect responses UNKNOWN: $label", async response => {
  raw(response); const result = await telegramSendMessage(credentials, { chatId: "987654", text: "Hello" }, guard);
  expect(result).toMatchObject({ status: "unknown", attempted: true }); noSecrets(result); expect(m.request).toHaveBeenCalledOnce();
});
it.each([400, 401, 403, 404])("records a definite Telegram %i rejection without private provider errors", async code => {
  raw({ status: code, body: JSON.stringify({ ok: false, error_code: code, description: `CANARY_PRIVATE_PROVIDER ${token}` }) });
  const result = await telegramSendMessage(credentials, { chatId: "987654", text: "Hello" }, guard);
  expect(result).toMatchObject({ status: "rejected", attempted: true, reason: "PROVIDER_REJECTED", errorCode: code }); noSecrets(result);
});
it.each([1, 30, 86400])("returns the confirmed bounded 429 delay %i without retrying", async retry => {
  raw({ status: 429, body: JSON.stringify({ ok: false, error_code: 429, parameters: { retry_after: retry } }) });
  expect(await telegramSendMessage(credentials, { chatId: "987654", text: "Hello" }, guard)).toMatchObject({ status: "rejected", reason: "RATE_LIMITED", retryAfterSeconds: retry }); expect(m.request).toHaveBeenCalledOnce();
});
it.each([0, -1, 1.5, "30", 86401])("does not invent or shorten an invalid/excessive provider delay %j", async retry => {
  raw({ status: 429, body: JSON.stringify({ ok: false, error_code: 429, parameters: { retry_after: retry } }) });
  const result = await telegramSendMessage(credentials, { chatId: "987654", text: "Hello" }, guard);
  expect(result).toMatchObject({ status: "rejected", reason: "RATE_LIMITED" }); expect(result).not.toHaveProperty("retryAfterSeconds"); expect(m.request).toHaveBeenCalledOnce();
});
