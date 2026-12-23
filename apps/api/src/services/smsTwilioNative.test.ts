import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ request: vi.fn(), resolve: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), create: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { smsConfig: { findUnique: m.findUnique, upsert: m.upsert }, smsMessage: { findUnique: m.findUnique, create: m.create } } }));
vi.mock("./flow/flowHttp", async original => ({ ...await original<typeof import("./flow/flowHttp")>(), requestPublicUrl: m.request }));
vi.mock("../lib/ssrfGuard", () => ({ resolvePublicWebhookDestination: m.resolve }));
import { dispatchToGateway, sendSms, upsertConfig } from "./sms.service";
import { decryptToken, encryptToken, isEncryptedToken } from "../lib/tokenCrypto";
const accountSid = `AC${"a".repeat(32)}`, authToken = "fixture-private-auth-token";
const sender = "+15005550006", recipient = "+15005550009", message = "Approved € SMS & terms";
const sid = `SM${"b".repeat(32)}`;
const config = { provider: "TWILIO_NATIVE", senderId: sender, apiKey: accountSid, apiSecret: authToken, baseUrl: "https://api.twilio.com", enabled: true };
const receipt = { account_sid: accountSid, sid, from: sender, to: recipient, body: message, direction: "outbound-api", status: "queued", error_code: null };
beforeEach(() => {
  vi.resetAllMocks(); m.findUnique.mockResolvedValue(null); m.upsert.mockImplementation(async ({ create }) => create);
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); return { status: 201, body: JSON.stringify(receipt) }; });
});
it("uses only the official HTTPS endpoint, form encoding and header-only Basic auth after one final guard", async () => {
  const guard = vi.fn().mockResolvedValue(undefined);
  expect(await dispatchToGateway({ ...config, apiKey: encryptToken(accountSid), apiSecret: encryptToken(authToken), baseUrl: "https://untrusted.example.test" }, recipient, message, guard)).toEqual({ status: "SENT", providerMessageId: sid, error: null });
  expect(guard).toHaveBeenCalledTimes(1); expect(m.request).toHaveBeenCalledTimes(1);
  const [url, options] = m.request.mock.calls[0]; expect(url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`);
  expect(options).toMatchObject({ method: "POST", httpsOnly: true, maxResponseBytes: 64 * 1024, headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}` } });
  expect(Object.fromEntries(new URLSearchParams(options.body))).toEqual({ To: recipient, From: sender, Body: message }); expect(url + options.body).not.toContain(authToken);
});
it("fails a rejected final guard before transport starts and never exposes its raw error", async () => {
  const result = await dispatchToGateway(config, recipient, message, async () => { throw new Error(authToken); });
  expect(result).toMatchObject({ status: "FAILED", providerMessageId: null }); expect(JSON.stringify(result)).not.toContain(authToken); expect(m.request).toHaveBeenCalledTimes(1);
});
it.each([400, 401, 403, 404, 422])("keeps definitive HTTP %s rejection sanitized without retry", async status => {
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); return { status, body: JSON.stringify({ message: authToken, to: recipient }) }; });
  const result = await dispatchToGateway(config, recipient, message); expect(result.status).toBe("FAILED"); expect(JSON.stringify(result)).not.toContain(authToken); expect(m.request).toHaveBeenCalledTimes(1);
});
it.each([408, 429, 500, 503])("treats ambiguous HTTP %s as UNKNOWN and never retries", async status => {
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); return { status, body: authToken }; });
  const result = await dispatchToGateway(config, recipient, message); expect(result.status).toBe("UNKNOWN"); expect(JSON.stringify(result)).not.toContain(authToken); expect(m.request).toHaveBeenCalledTimes(1);
});
it.each(["account_sid", "from", "to", "body", "direction", "sid"])("rejects a success receipt with mismatched %s without storing a foreign ID", async field => {
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); return { status: 201, body: JSON.stringify({ ...receipt, [field]: "foreign-value" }) }; });
  expect(await dispatchToGateway(config, recipient, message)).toMatchObject({ status: "UNKNOWN", providerMessageId: null }); expect(m.request).toHaveBeenCalledTimes(1);
});
it("treats empty/malformed success and a lost response after starting as UNKNOWN", async () => {
  for (const body of [null, "", "not JSON", "{}"]) {
    m.request.mockImplementationOnce(async (_url, options) => { await options.beforeRequest(); return { status: 201, body }; }); expect((await dispatchToGateway(config, recipient, message)).status).toBe("UNKNOWN");
  }
  m.request.mockImplementationOnce(async (_url, options) => { await options.beforeRequest(); throw new Error(authToken); });
  const result = await dispatchToGateway(config, recipient, message); expect(result.status).toBe("UNKNOWN"); expect(JSON.stringify(result)).not.toContain(authToken); expect(m.request).toHaveBeenCalledTimes(5);
});
it("preserves a matched negative provider status as failed but never calls accepted queued state delivered", async () => {
  m.request.mockImplementationOnce(async (_url, options) => { await options.beforeRequest(); return { status: 201, body: JSON.stringify({ ...receipt, status: "failed" }) }; });
  expect(await dispatchToGateway(config, recipient, message)).toEqual({ status: "FAILED", providerMessageId: sid, error: expect.any(String) });
  expect(await dispatchToGateway(config, recipient, message)).toEqual({ status: "SENT", providerMessageId: sid, error: null });
});
it("validates native credentials and international numbers before a request or enabling settings", async () => {
  for (const invalid of [{ apiKey: "not-account-sid" }, { apiSecret: null }, { senderId: "BRAND" }]) {
    expect((await dispatchToGateway({ ...config, ...invalid }, recipient, message)).status).toBe("FAILED");
  }
  expect((await dispatchToGateway(config, "15005550009", message)).status).toBe("FAILED"); expect(m.request).not.toHaveBeenCalled();
  await expect(upsertConfig("workspace", { provider: "TWILIO_NATIVE", enabled: true, senderId: sender })).rejects.toMatchObject({ statusCode: 400 }); expect(m.upsert).not.toHaveBeenCalled();
});
it("stores native credentials encrypted at the fixed origin without DNS checks or public secret disclosure", async () => {
  const result = await upsertConfig("workspace", { provider: "TWILIO_NATIVE", senderId: sender, apiKey: accountSid, apiSecret: authToken, enabled: true });
  const saved = m.upsert.mock.calls[0][0].create; expect(saved).toMatchObject({ tenantId: "workspace", provider: "TWILIO_NATIVE", baseUrl: "https://api.twilio.com", enabled: true });
  expect(isEncryptedToken(saved.apiKey)).toBe(true); expect(decryptToken(saved.apiKey)).toBe(accountSid); expect(decryptToken(saved.apiSecret)).toBe(authToken);
  expect(JSON.stringify(result)).not.toMatch(new RegExp(`${accountSid}|${authToken}|v1:`)); expect(m.resolve).not.toHaveBeenCalled(); expect(m.request).not.toHaveBeenCalled();
});
it("keeps an existing native envelope when fields are blank and does not accept a custom native endpoint", async () => {
  const existing = { ...config, apiKey: encryptToken(accountSid), apiSecret: encryptToken(authToken) }; m.findUnique.mockResolvedValue(existing);
  await upsertConfig("workspace", { provider: "TWILIO_NATIVE", senderId: sender, enabled: true });
  expect(m.upsert.mock.calls[0][0].update).toMatchObject({ apiKey: existing.apiKey, apiSecret: existing.apiSecret });
  await expect(upsertConfig("workspace", { provider: "TWILIO_NATIVE", baseUrl: "https://proxy.example.test", enabled: false })).rejects.toMatchObject({ statusCode: 400 }); expect(m.upsert).toHaveBeenCalledTimes(1);
});
it("a disabled native setup clears old proxy secrets and cannot later enable them as native credentials", async () => {
  m.findUnique.mockResolvedValue({ ...config, provider: "TWILIO", apiKey: encryptToken(accountSid), apiSecret: encryptToken(authToken) });
  await upsertConfig("workspace", { provider: "TWILIO_NATIVE", senderId: sender, enabled: false });
  const changed = m.upsert.mock.calls[0][0].update; expect(changed).toMatchObject({ provider: "TWILIO_NATIVE", apiKey: null, apiSecret: null, enabled: false });
  m.findUnique.mockResolvedValue(changed);
  await expect(upsertConfig("workspace", { provider: "TWILIO_NATIVE", senderId: sender, enabled: true })).rejects.toMatchObject({ statusCode: 400 });
  expect(m.upsert).toHaveBeenCalledTimes(1); expect(m.request).not.toHaveBeenCalled();
});
it.each(["GENERIC", "TWILIO", "MSG91"])("keeps saved %s configs on the original JSON proxy contract", async provider => {
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); return { status: 202, body: '{"id":"proxy-receipt"}' }; });
  const old = { ...config, provider, baseUrl: "https://proxy.example.test/sms", apiKey: "proxy-key", apiSecret: "proxy-secret", senderId: "BRAND" };
  expect((await dispatchToGateway(old, "919900000001", message)).status).toBe("SENT");
  const [url, options] = m.request.mock.calls[0]; expect(url).toBe(old.baseUrl); expect(options.headers.Authorization).toBe("Bearer proxy-key"); expect(JSON.parse(options.body)).toEqual({ to: "919900000001", message, sender: "BRAND", apiKey: "proxy-key" });
});
it("blocks an incomplete native manual send before creating a send record", async () => {
  m.findUnique.mockResolvedValue({ ...config, apiSecret: null }); await expect(sendSms({ tenantId: "workspace", requestedByUserId: "operator", to: recipient, body: message })).rejects.toMatchObject({ statusCode: 400 }); expect(m.create).not.toHaveBeenCalled(); expect(m.request).not.toHaveBeenCalled();
});
it("returns a prior native manual request without another send even when its saved credentials later become incomplete", async () => {
  const prior = { id: "already-saved", tenantId: "workspace", to: recipient, body: message, scheduledAt: null, status: "UNKNOWN" };
  m.findUnique.mockResolvedValueOnce({ ...config, apiSecret: null }).mockResolvedValueOnce(prior);
  expect(await sendSms({ tenantId: "workspace", requestedByUserId: "operator", to: recipient, body: message, requestKey: "manual:stable-request" })).toEqual(prior);
  expect(m.create).not.toHaveBeenCalled(); expect(m.request).not.toHaveBeenCalled();
});
