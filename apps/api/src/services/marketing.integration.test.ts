import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "@nexaflow/db";
import { ApiError, type EmailDesign } from "@nexaflow/shared";
import { ZodError } from "zod";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.JWT_SECRET ??= "marketing-fixture-secret-at-least-32-characters"; process.env.JWT_REFRESH_SECRET ??= "marketing-fixture-refresh-secret-at-least-32"; });
const m = vi.hoisted(() => ({ request: vi.fn(), mail: vi.fn(), readiness: vi.fn(), features: vi.fn(), beforeWrite: null as (() => Promise<void>) | null, writes: 0 }));
vi.mock("./email.service", () => ({ sendEmail: m.mail, getMarketingEmailReadiness: m.readiness }));
vi.mock("./flow/flowHttp", async original => ({ ...await original<typeof import("./flow/flowHttp")>(), requestPublicUrl: m.request }));
vi.mock("./features.service", async original => ({ ...await original<typeof import("./features.service")>(), getTenantFeatures: m.features }));
vi.mock("./chatMediaStorage.service", async original => { const module = await original<typeof import("./chatMediaStorage.service")>(); return { ...module, storeChatUpload: async (input: Parameters<typeof module.storeChatUpload>[0]) => (await import("../lib/mediaStorage")).storeMedia(input) }; });
import smsRouter from "../routes/sms.routes";
import emailRouter from "../routes/email-marketing.routes";
import mediaRouter from "../routes/media.routes";
import { publicEmailUnsubscribeRouter } from "../routes/email-unsubscribe.routes";
import { createEmailUnsubscribeToken } from "./emailUnsubscribe.service";
import { emailBroadcastToSegment } from "./emailMarketing.service";
import { cancelSmsSchedule, processScheduledSms, reconcileStaleSmsSends, scheduleSms } from "./smsSchedule.service";
import { activateEmailCampaign, cancelEmailCampaign, createEmailCampaign, getEmailCampaign, processEmailDelivery, reconcileEmailCampaigns } from "./emailCampaign.service";
import { sendSms, upsertConfig } from "./sms.service";

describe.skipIf(process.env.NEXAFLOW_MARKETING_DB_TEST !== "1")("Email and SMS acceptance on isolated PostgreSQL and HTTP", () => {
  const prefix = `marketing-fixture-${randomUUID()}`;
  let tenantId: string; let userId: string; let contactId: string; let segmentId: string; let token: string;
  let server: Server; let origin: string;
  let mediaDir: string;
  const tenants = new Set<string>();
  const contactEmail = "asha@marketing.example.test";
  const phone = "+919900000001";
  const design: EmailDesign = { version: 1, blocks: [{ id: "heading", type: "HEADING", text: "Hello {{first_name}}" }, { id: "body", type: "TEXT", text: "Offer for {{email}}" }, { id: "button", type: "BUTTON", text: "View", url: "https://store.example.test/offer" }] };
  const headers = () => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_(?:marketing_[a-z\d_]+|calling_test_wa)$/.test(url.pathname)) throw new Error("An explicit isolated marketing database is required.");
    for (const other of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (other && new URL(other).href !== url.href) throw new Error("All test DB connections must use the same isolated database.");
    const app = express(); app.use(express.json());
    mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), "nexa-marketing-media-")); vi.stubEnv("MEDIA_STORAGE_DIR", mediaDir);
    app.use("/public/email-unsubscribe", publicEmailUnsubscribeRouter);
    app.use("/api/v1/sms", smsRouter); app.use("/api/v1/email-marketing", emailRouter);
    app.use("/api/v1/media", mediaRouter);
    app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => { res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ success: false }); });
    await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
    const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture server missing.");
    origin = `http://127.0.0.1:${address.port}`;
    vi.stubEnv("API_URL", origin);
  });
  beforeEach(async () => {
    m.mail.mockReset().mockImplementation(async payload => { await payload.beforeSend?.(); }); m.readiness.mockReset().mockResolvedValue({ configured: true }); m.features.mockReset().mockResolvedValue({ campaigns: true }); m.beforeWrite = null; m.writes = 0;
    m.request.mockReset().mockImplementation(async (_url, options) => { await m.beforeWrite?.(); await options.beforeRequest?.(); m.writes += 1; return { status: 202, body: JSON.stringify({ id: `fixture-gateway-${m.writes}` }) }; });
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS" } }); tenantId = tenant.id; tenants.add(tenantId);
    const user = await prisma.user.create({ data: { tenantId, name: prefix, email: `${randomUUID()}@marketing.example.test`, password: "fixture-hash-not-for-login", role: "BUSINESS_ADMIN", status: "ACTIVE", emailVerified: new Date() } }); userId = user.id;
    token = jwt.sign({ userId, tenantId, role: "BUSINESS_ADMIN", tokenUse: "access", authSessionVersion: 0 }, process.env.JWT_SECRET!, { expiresIn: 3600 });
    const contact = await prisma.contact.create({ data: { tenantId, name: "Asha Kumar", phoneNumber: phone, email: contactEmail, tags: [] } }); contactId = contact.id;
    const segment = await prisma.segment.create({ data: { tenantId, name: prefix, sources: [] } }); segmentId = segment.id;
    await prisma.smsConfig.create({ data: { tenantId, enabled: true, provider: "GENERIC", baseUrl: "https://gateway.example.test/messages", apiKey: "fixture-token-never-sent" } });
  });
  afterEach(async () => {
    const ids = [...tenants];
    await prisma.smsMessage.deleteMany({ where: { tenantId: { in: ids } } });
    await prisma.smsConfig.deleteMany({ where: { tenantId: { in: ids } } });
    await prisma.segment.deleteMany({ where: { tenantId: { in: ids } } });
    await prisma.tenant.deleteMany({ where: { id: { in: ids }, name: prefix } }); tenants.clear();
    for (const id of ids) await fs.rm(path.join(mediaDir, id), { recursive: true, force: true });
  });
  afterAll(async () => { vi.unstubAllEnvs(); await new Promise<void>(resolve => server.close(() => resolve())); await fs.rm(mediaDir, { recursive: true, force: true }); await prisma.$disconnect(); });
  const scheduled = () => scheduleSms({ tenantId, requestedByUserId: userId, segmentId, body: "A scheduled offer", scheduledAt: new Date(Date.now() + 60_000), clientRequestId: randomUUID() });

  it("saves/reopens/reuses typed Email content through authenticated HTTP and rejects unsafe HTML/foreign ownership", async () => {
    expect((await fetch(`${origin}/api/v1/email-marketing/templates`)).status).toBe(401);
    const created = await fetch(`${origin}/api/v1/email-marketing/templates`, { method: "POST", headers: headers(), body: JSON.stringify({ name: "Visual offer", subject: "Hello", body: "fallback", design }) });
    expect(created.status).toBe(201); const saved = (await created.json()).data;
    const loaded = (await (await fetch(`${origin}/api/v1/email-marketing/templates/${saved.id}`, { headers: headers() })).json()).data;
    expect(loaded.design).toEqual(design); expect(loaded.body).toContain("{{first_name}}"); expect(m.mail).not.toHaveBeenCalled();
    const invalid = await fetch(`${origin}/api/v1/email-marketing/templates`, { method: "POST", headers: headers(), body: JSON.stringify({ name: "Invalid", subject: "Hi", body: "fallback", design: { version: 1, blocks: [{ id: "x", type: "IMAGE", url: "javascript:alert(1)", alt: "x" }] } }) });
    expect(invalid.status).toBe(400);
    const foreign = await prisma.tenant.create({ data: { name: prefix } }); tenants.add(foreign.id);
    const foreignTemplate = await prisma.emailCampaignTemplate.create({ data: { tenantId: foreign.id, name: "Foreign", subject: "Secret", body: "secret" } });
    expect((await fetch(`${origin}/api/v1/email-marketing/templates/${foreignTemplate.id}`, { headers: headers() })).status).toBe(404);
    await emailBroadcastToSegment(tenantId, segmentId, "Hi", loaded.body, loaded.design);
    expect(m.mail).toHaveBeenCalledWith(expect.objectContaining({ requireDelivery: true, html: expect.stringContaining("Hello Asha"), headers: expect.objectContaining({ "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }) }));
  });
  it("GET confirms only; POST unsubscribes email idempotently without changing WhatsApp consent or a changed address", async () => {
    const link = `${origin}/public/email-unsubscribe?token=${encodeURIComponent(createEmailUnsubscribeToken(tenantId, contactId, contactEmail))}`;
    expect((await fetch(link)).status).toBe(200);
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: contactId } })).emailOptedOut).toBe(false);
    expect((await fetch(link, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" })).status).toBe(200);
    expect((await fetch(link, { method: "POST" })).status).toBe(200);
    expect(await prisma.contact.findUniqueOrThrow({ where: { id: contactId } })).toMatchObject({ emailOptedOut: true, optedOut: false, emailUnsubscribedAt: expect.any(Date) });
    await prisma.contact.update({ where: { id: contactId }, data: { email: "changed@example.test", emailOptedOut: false } });
    expect((await fetch(link, { method: "POST" })).status).toBe(400);
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: contactId } })).emailOptedOut).toBe(false);
  });
  it("uploads a real LOCAL image, saves/reloads its owned relative reference and expands local preview safely", async () => {
    const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO/a7S8AAAAASUVORK5CYII=", "base64");
    const uploaded = await fetch(`${origin}/api/v1/media/email-upload?kind=image&fileName=image.png`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" }, body: bytes });
    expect(uploaded.status).toBe(201); const asset = (await uploaded.json()).data;
    expect(asset.url).toMatch(new RegExp(`^/api/v1/media/file/${tenantId}/`));
    expect(Buffer.from(await (await fetch(origin + asset.url)).arrayBuffer())).toEqual(bytes);
    const imageDesign = { version: 1, blocks: [{ id: "image", type: "IMAGE", url: asset.url, alt: "Uploaded local image" }] };
    const saved = await fetch(`${origin}/api/v1/email-marketing/templates`, { method: "POST", headers: headers(), body: JSON.stringify({ name: "Local image", subject: "Image", body: "Image", design: imageDesign }) }); expect(saved.status).toBe(201);
    const id = (await saved.json()).data.id;
    const loaded = (await (await fetch(`${origin}/api/v1/email-marketing/templates/${id}`, { headers: headers() })).json()).data; expect(loaded.design).toEqual(imageDesign);
    const preview = await fetch(`${origin}/api/v1/email-marketing/preview`, { method: "POST", headers: headers(), body: JSON.stringify({ design: imageDesign }) }); expect(preview.status).toBe(200); expect((await preview.json()).data.html).toContain(origin + asset.url);
    expect((await fetch(`${origin}/api/v1/email-marketing/templates`, { method: "POST", headers: headers(), body: JSON.stringify({ name: "Foreign image", subject: "Image", body: "Image", design: { version: 1, blocks: [{ id: "image", type: "IMAGE", url: asset.url.replace(tenantId, "foreign"), alt: "Foreign" }] } }) })).status).toBe(403);
  });
  it("rechecks email-only opt-out immediately before each recipient and never reports missing transport as accepted", async () => {
    const second = await prisma.contact.create({ data: { tenantId, name: "Second", phoneNumber: "+919900000002", email: "second@example.test", tags: [] } });
    m.mail.mockImplementationOnce(async () => { await prisma.contact.update({ where: { id: second.id }, data: { emailOptedOut: true } }); });
    const result = await emailBroadcastToSegment(tenantId, segmentId, "Offer", "Hello");
    expect(result).toMatchObject({ total: 2, sent: 1, skipped: 1, failed: 0 });
    m.mail.mockRejectedValue(new Error("No configured mail transport"));
    expect(await emailBroadcastToSegment(tenantId, segmentId, "Offer", "Hello")).toMatchObject({ sent: 0, failed: 1 });
  });
  it("keeps unconfigured email drafts but rejects fresh queue/start before any durable audience is added", async () => {
    m.readiness.mockResolvedValue({ configured: false });
    const input = { tenantId, requestedByUserId: userId, segmentId, subject: "Waiting for sender setup", body: "Keep this draft", clientRequestId: randomUUID() };
    await expect(createEmailCampaign({ ...input, mode: "SEND" })).rejects.toMatchObject({ code: "EMAIL_DELIVERY_UNAVAILABLE", statusCode: 503 });
    expect(await prisma.emailMarketingCampaign.count({ where: { tenantId } })).toBe(0); expect(await prisma.emailMarketingDelivery.count({ where: { tenantId } })).toBe(0);
    const saved = await createEmailCampaign({ ...input, mode: "DRAFT" });
    await expect(activateEmailCampaign(tenantId, saved.id, userId)).rejects.toMatchObject({ code: "EMAIL_DELIVERY_UNAVAILABLE" });
    expect(await prisma.emailMarketingCampaign.findFirst({ where: { tenantId, id: saved.id }, select: { status: true } })).toEqual({ status: "DRAFT" });
    expect(await prisma.emailMarketingDelivery.count({ where: { tenantId, campaignId: saved.id } })).toBe(1); expect(m.mail).not.toHaveBeenCalled();
  });
  it("claims an explicitly configured native Twilio schedule once through its fixed, authenticated transport", async () => {
    const accountSid = `AC${"c".repeat(32)}`, authToken = "fixture-native-twilio-token", from = "+15005550006", sid = `SM${"d".repeat(32)}`;
    await upsertConfig(tenantId, { provider: "TWILIO_NATIVE", apiKey: accountSid, apiSecret: authToken, senderId: from, enabled: true });
    const config = await prisma.smsConfig.findUniqueOrThrow({ where: { tenantId } }); expect(config.apiKey).not.toBe(accountSid); expect(config.apiSecret).not.toBe(authToken); expect(config.baseUrl).toBe("https://api.twilio.com");
    m.request.mockImplementation(async (url, options) => {
      await options.beforeRequest(); m.writes += 1; expect(url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`);
      expect(options.headers.Authorization).toBe(`Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`);
      const content = Object.fromEntries(new URLSearchParams(options.body));
      return { status: 201, body: JSON.stringify({ account_sid: accountSid, sid, from: content.From, to: content.To, body: content.Body, direction: "outbound-api", status: "queued", error_code: null }) };
    });
    const future = new Date(Date.now() + 60_000);
    const schedule = await scheduleSms({ tenantId, requestedByUserId: userId, to: phone, body: "Native scheduled SMS", scheduledAt: future, clientRequestId: randomUUID() });
    await Promise.all([processScheduledSms(tenantId, schedule.messages[0].id, future), processScheduledSms(tenantId, schedule.messages[0].id, future)]);
    expect(m.writes).toBe(1); expect(await prisma.smsMessage.findFirst({ where: { tenantId, id: schedule.messages[0].id }, select: { status: true, providerMessageId: true, provider: true } })).toEqual({ status: "SENT", providerMessageId: sid, provider: "TWILIO_NATIVE" });
  });
  it("native Twilio respects a revoked schedule operator at the final guard and never reclaims its stopped message", async () => {
    await upsertConfig(tenantId, { provider: "TWILIO_NATIVE", apiKey: `AC${"c".repeat(32)}`, apiSecret: "fixture-native-twilio-token", senderId: "+15005550006", enabled: true });
    const future = new Date(Date.now() + 60_000); const schedule = await scheduleSms({ tenantId, requestedByUserId: userId, to: phone, body: "Stop before transport", scheduledAt: future, clientRequestId: randomUUID() });
    m.request.mockImplementation(async (_url, options) => { await prisma.user.update({ where: { id: userId }, data: { role: "AGENT" } }); await options.beforeRequest(); m.writes += 1; throw new Error("Must never reach provider"); });
    await processScheduledSms(tenantId, schedule.messages[0].id, future); await processScheduledSms(tenantId, schedule.messages[0].id, future);
    expect(m.writes).toBe(0); expect(m.request).toHaveBeenCalledTimes(1); expect(await prisma.smsMessage.findFirst({ where: { tenantId, id: schedule.messages[0].id }, select: { status: true } })).toEqual({ status: "FAILED" });
  });
  it("rejects native single schedules before persistence and honestly skips ineligible segment numbers", async () => {
    await upsertConfig(tenantId, { provider: "TWILIO_NATIVE", apiKey: `AC${"c".repeat(32)}`, apiSecret: "fixture-native-twilio-token", senderId: "+15005550006", enabled: true });
    const input = { tenantId, requestedByUserId: userId, body: "Native audience validation", scheduledAt: new Date(Date.now() + 60_000) };
    await expect(scheduleSms({ ...input, to: phone.replace(/^\+/, ""), clientRequestId: randomUUID() })).rejects.toMatchObject({ statusCode: 400 });
    expect(await prisma.smsMessage.count({ where: { tenantId } })).toBe(0);
    await prisma.contact.createMany({ data: [{ tenantId, name: "Missing country prefix", phoneNumber: "919900000002", tags: [] }, { tenantId, name: "Native identity", phoneNumber: "telegram:account:user", tags: [] }] });
    const mixed = await scheduleSms({ ...input, segmentId, clientRequestId: randomUUID() }); expect(mixed).toMatchObject({ total: 3, scheduled: 1, skipped: 2 }); expect(mixed.messages.map(row => row.to)).toEqual([phone]);
    await prisma.contact.update({ where: { id: contactId }, data: { phoneNumber: "919900000099" } });
    await expect(scheduleSms({ ...input, segmentId, clientRequestId: randomUUID() })).rejects.toThrow(/no eligible Twilio native recipients/);
    expect(await prisma.smsMessage.count({ where: { tenantId } })).toBe(1); expect(m.request).not.toHaveBeenCalled(); expect(m.writes).toBe(0);
  });
  it("deduplicates concurrent schedules and concurrent worker claims before one provider write", async () => {
    const input = { tenantId, requestedByUserId: userId, to: phone, body: "Once", scheduledAt: new Date(Date.now() + 60_000), clientRequestId: randomUUID() };
    const [first, second] = await Promise.all([scheduleSms(input), scheduleSms(input)]);
    expect(first.messages[0].id).toBe(second.messages[0].id); expect(await prisma.smsMessage.count({ where: { tenantId } })).toBe(1);
    const now = new Date(Date.now() + 120_000);
    await Promise.all([processScheduledSms(tenantId, first.messages[0].id, now), processScheduledSms(tenantId, first.messages[0].id, now)]);
    expect(m.writes).toBe(1); expect((await prisma.smsMessage.findUniqueOrThrow({ where: { id: first.messages[0].id } })).status).toBe("SENT");
    await expect(scheduleSms({ ...input, body: "Changed" })).rejects.toThrow(/already used/i);
  });
  it("cancels only unclaimed owned schedules and never dispatches a cancelled row", async () => {
    const result = await scheduled(); const id = result.messages[0].id;
    await expect(cancelSmsSchedule("foreign", id)).rejects.toThrow(/not found/i);
    await cancelSmsSchedule(tenantId, id); await cancelSmsSchedule(tenantId, id);
    await processScheduledSms(tenantId, id, new Date(Date.now() + 120_000)); expect(m.writes).toBe(0);
    expect((await prisma.smsMessage.findUniqueOrThrow({ where: { id } })).status).toBe("CANCELLED");
  });
  it.each(["actor", "contact", "gateway", "partner", "entitlement"])("rechecks %s at final pre-write boundary and sends nothing when changed", async kind => {
    const result = await scheduled(); const id = result.messages[0].id;
    m.beforeWrite = async () => {
      if (kind === "actor") await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
      if (kind === "contact") await prisma.contact.update({ where: { id: contactId }, data: { optedOut: true } });
      if (kind === "gateway") await prisma.smsConfig.update({ where: { tenantId }, data: { apiKey: "changed-fixture" } });
      if (kind === "entitlement") m.features.mockResolvedValue({ campaigns: false });
      if (kind === "partner") { const parent = await prisma.tenant.create({ data: { name: prefix, type: "WHITE_LABEL", status: "SUSPENDED" } }); tenants.add(parent.id); await prisma.tenant.update({ where: { id: tenantId }, data: { parentTenantId: parent.id } }); }
    };
    await processScheduledSms(tenantId, id, new Date(Date.now() + 120_000)); expect(m.writes).toBe(0);
    expect((await prisma.smsMessage.findUniqueOrThrow({ where: { id } })).status).toBe("FAILED");
  });
  it("records negative acknowledgement and unknown outcome honestly and does not replay either", async () => {
    const first = await scheduled();
    m.request.mockImplementationOnce(async (_url, options) => { await options.beforeRequest(); m.writes += 1; return { status: 200, body: '{"success":false}' }; });
    await processScheduledSms(tenantId, first.messages[0].id, new Date(Date.now() + 120_000));
    expect((await prisma.smsMessage.findUniqueOrThrow({ where: { id: first.messages[0].id } })).status).toBe("FAILED");
    const second = await scheduled();
    m.request.mockImplementationOnce(async (_url, options) => { await options.beforeRequest(); m.writes += 1; throw new Error("Lost acknowledgement"); });
    await processScheduledSms(tenantId, second.messages[0].id, new Date(Date.now() + 120_000));
    await processScheduledSms(tenantId, second.messages[0].id, new Date(Date.now() + 120_000));
    expect(m.writes).toBe(2); expect((await prisma.smsMessage.findUniqueOrThrow({ where: { id: second.messages[0].id } })).status).toBe("UNKNOWN");
  });
  it("reconciles interrupted claims to UNKNOWN and template CRUD through HTTP never sends", async () => {
    const result = await scheduled(); const id = result.messages[0].id;
    await prisma.smsMessage.update({ where: { id }, data: { status: "SENDING", claimedAt: new Date(Date.now() - 2 * 60 * 60_000) } });
    await reconcileStaleSmsSends(); await processScheduledSms(tenantId, id, new Date(Date.now() + 120_000)); expect(m.writes).toBe(0);
    expect((await prisma.smsMessage.findUniqueOrThrow({ where: { id } })).status).toBe("UNKNOWN");
    const response = await fetch(`${origin}/api/v1/sms/templates`, { method: "POST", headers: headers(), body: JSON.stringify({ name: "Reminder", body: "Your booking is tomorrow." }) }); expect(response.status).toBe(201);
    const saved = (await response.json()).data;
    expect((await fetch(`${origin}/api/v1/sms/templates/${saved.id}`, { method: "PATCH", headers: headers(), body: JSON.stringify({ name: "Reminder", body: "Changed reminder" }) })).status).toBe(200);
    expect((await fetch(`${origin}/api/v1/sms/templates/${saved.id}`, { method: "DELETE", headers: headers() })).status).toBe(200); expect(m.writes).toBe(0);
  });
  it("applies the same live permission/contact boundary to immediate SMS and blocks Partner sends", async () => {
    m.beforeWrite = async () => { await prisma.contact.update({ where: { id: contactId }, data: { optedOut: true } }); };
    const result = await sendSms({ tenantId, requestedByUserId: userId, to: phone, body: "Must be stopped", requestKey: randomUUID() });
    expect(result.status).toBe("FAILED"); expect(m.writes).toBe(0);
    const partner = await prisma.user.create({ data: { tenantId, name: prefix, email: `${randomUUID()}@marketing.example.test`, password: "fixture", role: "WHITE_LABEL_ADMIN", status: "ACTIVE" } });
    const partnerToken = jwt.sign({ userId: partner.id, tenantId, role: "WHITE_LABEL_ADMIN", tokenUse: "access" }, process.env.JWT_SECRET!, { expiresIn: 3600 });
    const response = await fetch(`${origin}/api/v1/sms/send`, { method: "POST", headers: { ...headers(), Authorization: `Bearer ${partnerToken}` }, body: JSON.stringify({ to: phone, body: "Forbidden" }) });
    expect(response.status).toBe(403); expect(m.writes).toBe(0);
  });
  it("never labels provider acceptance FAILED if scheduled SMS final persistence fails", async () => {
    const result = await scheduled(); const id = result.messages[0].id;
    const original = prisma.smsMessage.updateMany.bind(prisma.smsMessage);
    let failed = false;
    const spy = vi.spyOn(prisma.smsMessage, "updateMany").mockImplementation(args => {
      if (!failed && args.data.status === "SENT") { failed = true; throw new Error("Fixture final persistence failure"); }
      return original(args);
    });
    try { await processScheduledSms(tenantId, id, new Date(Date.now() + 120_000)); } finally { spy.mockRestore(); prisma.smsMessage.updateMany = original; }
    expect(m.writes).toBe(1); expect((await prisma.smsMessage.findUniqueOrThrow({ where: { id } })).status).toBe("UNKNOWN");
  });
  const emailInput = (mode: "DRAFT" | "SEND" | "SCHEDULE" = "SEND") => ({ tenantId, requestedByUserId: userId, segmentId, subject: "Durable offer", body: "Plain fallback", design, mode, clientRequestId: randomUUID(), ...(mode === "SCHEDULE" ? { scheduledAt: new Date(Date.now() + 60_000) } : {}) });
  it("pins/deduplicates an Email snapshot, reuses request identity and claims each recipient once", async () => {
    await prisma.contact.create({ data: { tenantId, name: "Duplicate", phoneNumber: "+919900000002", email: contactEmail.toUpperCase(), tags: [] } });
    const input = emailInput();
    const [first, second] = await Promise.all([createEmailCampaign(input), createEmailCampaign(input)]); expect(first.id).toBe(second.id);
    const saved = await getEmailCampaign(tenantId, first.id); expect(saved.deliveries).toHaveLength(1);
    await prisma.emailCampaignTemplate.create({ data: { tenantId, name: "Unrelated content", subject: "Changed", body: "Must not replace pinned design" } });
    await Promise.all([processEmailDelivery(tenantId, saved.deliveries[0].id), processEmailDelivery(tenantId, saved.deliveries[0].id)]);
    expect(m.mail).toHaveBeenCalledTimes(1); expect(m.mail).toHaveBeenCalledWith(expect.objectContaining({ html: expect.stringContaining("Hello Asha"), noTransportFallback: true, idempotencyKey: expect.stringContaining(saved.deliveries[0].id) }));
    expect((await getEmailCampaign(tenantId, saved.id)).status).toBe("COMPLETE");
    await expect(createEmailCampaign({ ...input, subject: "Different" })).rejects.toThrow(/already used/i);
  });
  it("draft and future Email jobs cannot send early; cancellation preserves history and blocks pending claims", async () => {
    const draft = await createEmailCampaign(emailInput("DRAFT")); const saved = await getEmailCampaign(tenantId, draft.id);
    await processEmailDelivery(tenantId, saved.deliveries[0].id); expect(m.mail).not.toHaveBeenCalled();
    await activateEmailCampaign(tenantId, draft.id, userId, new Date(Date.now() + 60_000));
    await processEmailDelivery(tenantId, saved.deliveries[0].id); expect(m.mail).not.toHaveBeenCalled();
    await cancelEmailCampaign(tenantId, draft.id);
    await processEmailDelivery(tenantId, saved.deliveries[0].id, new Date(Date.now() + 120_000)); expect(m.mail).not.toHaveBeenCalled();
    expect((await getEmailCampaign(tenantId, draft.id)).deliveries[0].status).toBe("CANCELLED");
    await expect(getEmailCampaign("foreign", draft.id)).rejects.toThrow(/not found/i);
  });
  it.each(["unsubscribe", "actor", "partner", "address", "entitlement"])("stops a claimed email when %s changes at the transport boundary", async kind => {
    const campaign = await createEmailCampaign(emailInput()); const saved = await getEmailCampaign(tenantId, campaign.id);
    m.mail.mockImplementationOnce(async payload => {
      if (kind === "unsubscribe") await prisma.contact.update({ where: { id: contactId }, data: { emailOptedOut: true } });
      if (kind === "actor") await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
      if (kind === "partner") { const parent = await prisma.tenant.create({ data: { name: prefix, type: "WHITE_LABEL", status: "SUSPENDED" } }); tenants.add(parent.id); await prisma.tenant.update({ where: { id: tenantId }, data: { parentTenantId: parent.id } }); }
      if (kind === "address") await prisma.contact.update({ where: { id: contactId }, data: { email: "different@example.test" } });
      if (kind === "entitlement") m.features.mockResolvedValue({ campaigns: false });
      await payload.beforeSend(); throw new Error("Provider write must not be reached");
    });
    await processEmailDelivery(tenantId, saved.deliveries[0].id);
    expect((await getEmailCampaign(tenantId, campaign.id)).deliveries[0].status).toBe("SKIPPED");
  });
  it("does not retry an uncertain Email acknowledgement or a crashed claim", async () => {
    const campaign = await createEmailCampaign(emailInput()); const saved = await getEmailCampaign(tenantId, campaign.id);
    m.mail.mockImplementationOnce(async payload => { await payload.beforeSend(); throw new Error("Provider acknowledgement lost"); });
    await processEmailDelivery(tenantId, saved.deliveries[0].id); await processEmailDelivery(tenantId, saved.deliveries[0].id);
    expect(m.mail).toHaveBeenCalledTimes(1); expect((await getEmailCampaign(tenantId, campaign.id)).deliveries[0].status).toBe("UNKNOWN");
    const stalled = await createEmailCampaign(emailInput()); const pending = await getEmailCampaign(tenantId, stalled.id);
    await prisma.emailMarketingDelivery.update({ where: { id: pending.deliveries[0].id }, data: { status: "SENDING", claimedAt: new Date(Date.now() - 2 * 60 * 60_000) } });
    await reconcileEmailCampaigns(); await processEmailDelivery(tenantId, pending.deliveries[0].id); expect(m.mail).toHaveBeenCalledTimes(1);
    expect((await getEmailCampaign(tenantId, stalled.id)).status).toBe("UNKNOWN");
  });
  it("retains a post-acceptance database failure for UNKNOWN reconciliation instead of reporting rejection", async () => {
    const campaign = await createEmailCampaign(emailInput()); const saved = await getEmailCampaign(tenantId, campaign.id); const id = saved.deliveries[0].id;
    const original = prisma.emailMarketingDelivery.updateMany.bind(prisma.emailMarketingDelivery);
    const spy = vi.spyOn(prisma.emailMarketingDelivery, "updateMany").mockImplementation(args => { if (args.data.status === "ACCEPTED") throw new Error("Fixture final persistence failure"); return original(args); });
    try { await expect(processEmailDelivery(tenantId, id)).rejects.toThrow("Fixture final persistence failure"); } finally { spy.mockRestore(); prisma.emailMarketingDelivery.updateMany = original; }
    expect((await prisma.emailMarketingDelivery.findUniqueOrThrow({ where: { id } })).status).toBe("SENDING"); expect(m.mail).toHaveBeenCalledTimes(1);
    await reconcileEmailCampaigns(new Date(Date.now() + 2 * 60 * 60_000)); await processEmailDelivery(tenantId, id); expect(m.mail).toHaveBeenCalledTimes(1); expect((await prisma.emailMarketingDelivery.findUniqueOrThrow({ where: { id } })).status).toBe("UNKNOWN");
  });
  it("allows an already-claimed email to finish while cancellation stops every pending recipient", async () => {
    await prisma.contact.create({ data: { tenantId, name: "Other", phoneNumber: "+919900000002", email: "other@example.test", tags: [] } });
    const campaign = await createEmailCampaign(emailInput()); const saved = await getEmailCampaign(tenantId, campaign.id);
    m.mail.mockImplementationOnce(async payload => { await cancelEmailCampaign(tenantId, campaign.id); await payload.beforeSend(); });
    await processEmailDelivery(tenantId, saved.deliveries[0].id); await processEmailDelivery(tenantId, saved.deliveries[1].id);
    const final = await getEmailCampaign(tenantId, campaign.id); expect(final.status).toBe("CANCELLED"); expect(final.deliveries.map(row => row.status).sort()).toEqual(["ACCEPTED", "CANCELLED"]); expect(m.mail).toHaveBeenCalledTimes(1);
  });
  it("suppresses an unsubscribed address even if another/new contact shares that email", async () => {
    const token = createEmailUnsubscribeToken(tenantId, contactId, contactEmail);
    await fetch(`${origin}/public/email-unsubscribe?token=${encodeURIComponent(token)}`, { method: "POST" });
    await prisma.contact.create({ data: { tenantId, name: "New duplicate", phoneNumber: "+919900000002", email: contactEmail.toUpperCase(), tags: [] } });
    const campaign = await createEmailCampaign(emailInput()); const saved = await getEmailCampaign(tenantId, campaign.id);
    await processEmailDelivery(tenantId, saved.deliveries[0].id); expect(m.mail).not.toHaveBeenCalled();
    expect((await getEmailCampaign(tenantId, campaign.id)).deliveries[0].status).toBe("SKIPPED");
  });
});
