import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { UserRole } from "@nexaflow/shared";
const mocks = vi.hoisted(() => ({ credentials: vi.fn(), ask: vi.fn() }));
vi.mock("./wabaNumber.service", () => ({ resolveNumberCredentials: mocks.credentials }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: vi.fn() }));
vi.mock("./conversationSend.service", () => ({ sendConversationInteractive: mocks.ask }));
vi.mock("../lib/realtime", () => ({ emitWhatsAppCallRefresh: vi.fn() }));
vi.mock("./audit.service", () => ({ logAudit: vi.fn() }));
import { endWhatsAppCall, heartbeatWhatsAppCall, ingestWhatsAppCalls, sweepWhatsAppCalls } from "./whatsappCalling.service";
import { askCallPermission, getCallPermission, readOutgoingCall, startWhatsAppCall } from "./whatsappOutgoingCall.service";

const configured = process.env.CALLING_TEST_DATABASE_URL;
const suite = configured ? describe : describe.skip;
const sdp = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
const ns = "outcall-" + randomUUID();
const tenantId = ns + "-tenant", otherTenantId = ns + "-other", userId = ns + "-admin", agentId = ns + "-agent", idleAgentId = ns + "-idle";
const numberId = ns + "-number", phoneNumberId = ns + "-phone", wabaId = ns + "-waba", chat = ns + "-chat", phone = "919876500001";
const actor = { tenantId, userId, userRole: UserRole.BUSINESS_ADMIN }, agent = { tenantId, userId: agentId, userRole: UserRole.AGENT };
const stamp = () => String(Math.floor(Date.now() / 1000));
const hook = (value: object) => ingestWhatsAppCalls(wabaId, { messaging_product: "whatsapp", metadata: { phone_number_id: phoneNumberId }, ...value });
const answered = (id: string, extra = {}) => hook({ calls: [{ id, event: "connect", direction: "BUSINESS_INITIATED", to: phone, timestamp: stamp(), session: { sdp_type: "answer", sdp }, ...extra }] });
const status = (id: string, value: string, extra = {}) => hook({ statuses: [{ type: "call", id, status: value, timestamp: stamp(), recipient_id: phone, ...extra }] });
const ended = (id: string, extra = {}) => hook({ calls: [{ id, event: "terminate", direction: "BUSINESS_INITIATED", to: phone, timestamp: stamp(), status: "COMPLETED", ...extra }] });
const meta = (reply: () => Response | Promise<Response>) => vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => reply()));
const row = (id: string) => prisma.whatsAppCallSession.findUniqueOrThrow({ where: { id } });
const only = () => prisma.whatsAppCallSession.findFirstOrThrow({ where: { tenantId } });

suite("calls a member starts, on a real isolated Postgres", () => {
  beforeAll(async () => {
    const url = new URL(configured!);
    if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/nexaflow_calling_test_") || process.env.DATABASE_URL !== configured) throw Error("Isolated Calling DB guard failed");
    process.env.WHATSAPP_CALLING_ENABLED = "true";
    process.env.TENANT_TOKEN_ENCRYPTION_KEY = "calling-tests-only-encryption-key-with-32-characters";
    await prisma.tenant.createMany({ data: [{ id: tenantId, name: "Out", type: "DIRECT", wabaPhoneNumber: phoneNumberId, wabaId, wabaAccessToken: "offline-token" }, { id: otherTenantId, name: "Other", type: "DIRECT" }] });
    const user = (id: string, tenant: string, role: "BUSINESS_ADMIN" | "AGENT") => ({ id, tenantId: tenant, name: id, email: `${id}@example.test`, password: "not-a-live-password", role, status: "ACTIVE" as const });
    await prisma.user.createMany({ data: [user(userId, tenantId, "BUSINESS_ADMIN"), user(agentId, tenantId, "AGENT"), user(idleAgentId, tenantId, "AGENT"), user(ns + "-stranger", otherTenantId, "BUSINESS_ADMIN")] });
    await prisma.wabaNumber.create({ data: { id: numberId, tenantId, phoneNumberId, wabaId, isPrimary: true } });
    const contact = await prisma.contact.create({ data: { tenantId, phoneNumber: "+" + phone, name: "Asha", tags: [] } });
    await prisma.conversation.create({ data: { id: chat, tenantId, contactId: contact.id, wabaNumberId: numberId, agentId, channel: "WHATSAPP" } });
  });
  beforeEach(async () => {
    await prisma.whatsAppCallSession.deleteMany({ where: { tenantId } });
    vi.clearAllMocks();
    mocks.credentials.mockResolvedValue({ phoneNumberId, status: "ACTIVE", accessToken: "offline-token" });
  });
  afterAll(async () => { vi.unstubAllGlobals(); await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, otherTenantId] } } }); await prisma.$disconnect(); });

  async function dial(providerId = "wacid." + randomUUID()) {
    meta(() => Response.json({ messaging_product: "whatsapp", calls: [{ id: providerId }] }));
    return { providerId, ...(await startWhatsAppCall(actor, chat, sdp)) };
  }

  it("rings, connects on ACCEPTED and ends with the call length", async () => {
    const call = await dial();
    const body = JSON.parse((fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body);
    expect(body).toMatchObject({ messaging_product: "whatsapp", to: phone, action: "connect", session: { sdp_type: "offer", sdp }, biz_opaque_callback_data: call.id });
    expect(await readOutgoingCall(actor, call.id, call.claimToken)).toMatchObject({ status: "DIALING", answer: null });
    await answered(call.providerId);
    expect((await row(call.id)).answerEncrypted).not.toContain("v=0");
    expect(await readOutgoingCall(actor, call.id, call.claimToken)).toMatchObject({ status: "DIALING", answer: { type: "answer", sdp } });
    await status(call.providerId, "RINGING");
    expect((await row(call.id)).status).toBe("DIALING");
    await status(call.providerId, "ACCEPTED");
    expect(await row(call.id)).toMatchObject({ status: "CONNECTED", direction: "OUTBOUND" });
    await heartbeatWhatsAppCall(actor, call.id, call.claimToken);
    await ended(call.providerId, { duration: 42 });
    expect(await row(call.id)).toMatchObject({ status: "ENDED", durationSeconds: 42, answerEncrypted: null });
  });
  it("keeps declined, unanswered and failed calls apart", async () => {
    const declined = await dial(); await status(declined.providerId, "REJECTED"); await ended(declined.providerId);
    expect(await row(declined.id)).toMatchObject({ status: "REJECTED", endReason: "customer_declined" });
    const missed = await dial(); await ended(missed.providerId);
    expect((await row(missed.id)).status).toBe("MISSED");
    const failed = await dial(); await ended(failed.providerId, { status: ["FAILED"] });
    expect((await row(failed.id)).status).toBe("FAILED");
  });
  it("records an answered call even if the ACCEPTED update never came", async () => {
    const call = await dial(); await answered(call.providerId);
    await ended(call.providerId, { start_time: String(Number(stamp()) - 9), end_time: stamp(), duration: 9 });
    const saved = await row(call.id);
    expect(saved).toMatchObject({ status: "ENDED", durationSeconds: 9 }); expect(saved.connectedAt).not.toBeNull();
  });
  it("matches webhooks that arrive before Meta's reply is stored", async () => {
    const id = "wacid." + randomUUID();
    meta(async () => { await answered(id); return Response.json({ calls: [{ id }] }); });
    const call = await startWhatsAppCall(actor, chat, sdp);
    expect(await row(call.id)).toMatchObject({ providerCallId: id, status: "DIALING" });
    expect((await readOutgoingCall(actor, call.id, call.claimToken)).answer).not.toBeNull();
  });
  it("hangs up a call whose start was never confirmed once its ID arrives", async () => {
    meta(() => Promise.reject(new Error("timeout")));
    await expect(startWhatsAppCall(actor, chat, sdp)).rejects.toMatchObject({ statusCode: 502 });
    const call = await only(); expect(call.status).toBe("ENDING");
    meta(() => Response.json({ success: true }));
    await sweepWhatsAppCalls(); expect(fetch).not.toHaveBeenCalled();
    await status("wacid.late", "RINGING", { biz_opaque_callback_data: call.id });
    await sweepWhatsAppCalls(new Date(Date.now() + 20_000));
    expect(JSON.parse((fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body)).toMatchObject({ call_id: "wacid.late", action: "terminate" });
    expect((await row(call.id)).status).toBe("MISSED");
  });
  it("explains a missing permission and leaves the member free to call again", async () => {
    meta(() => Response.json({ error: { code: 138006, message: "raw provider text" } }, { status: 400 }));
    await expect(startWhatsAppCall(actor, chat, sdp)).rejects.toThrow(/not allowed calls yet/);
    expect(await only()).toMatchObject({ status: "FAILED", endReason: "start_refused" });
    await expect(dial()).resolves.toHaveProperty("claimToken");
  });
  it("starts one call when two tabs or two people dial together", async () => {
    meta(() => Response.json({ calls: [{ id: "wacid." + randomUUID() }] }));
    const results = await Promise.allSettled([startWhatsAppCall(actor, chat, sdp), startWhatsAppCall(actor, chat, sdp), startWhatsAppCall(agent, chat, sdp)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("stops ringing after the limit and on hang-up", async () => {
    const left = await dial(); meta(() => Response.json({ success: true }));
    await sweepWhatsAppCalls(new Date(Date.now() + 91_000));
    expect((await row(left.id)).status).toBe("MISSED");
    const hung = await dial(); meta(() => Response.json({ success: true }));
    expect(await endWhatsAppCall(actor, hung.id, hung.claimToken)).toEqual({ ended: true });
  });
  it("keeps other workspaces, unassigned agents, other tabs and support staff out", async () => {
    meta(() => Response.json({}));
    await expect(startWhatsAppCall({ tenantId: otherTenantId, userId: ns + "-stranger", userRole: UserRole.BUSINESS_ADMIN }, chat, sdp)).rejects.toMatchObject({ statusCode: 404 });
    await expect(startWhatsAppCall({ ...agent, userId: idleAgentId }, chat, sdp)).rejects.toMatchObject({ statusCode: 404 });
    await expect(startWhatsAppCall({ ...actor, actorUserId: "support" }, chat, sdp)).rejects.toMatchObject({ statusCode: 403 });
    expect(fetch).not.toHaveBeenCalled();
    const call = await dial();
    await expect(readOutgoingCall(actor, call.id, "a".repeat(43))).rejects.toMatchObject({ statusCode: 403 });
  });
  it("never calls a customer who opted out", async () => {
    meta(() => Response.json({}));
    await prisma.contact.updateMany({ where: { tenantId }, data: { optedOut: true } });
    try { await expect(startWhatsAppCall(actor, chat, sdp)).rejects.toThrow(/opted out/); await expect(askCallPermission(actor, chat)).rejects.toThrow(/opted out/); expect(fetch).not.toHaveBeenCalled(); }
    finally { await prisma.contact.updateMany({ where: { tenantId }, data: { optedOut: false } }); }
  });
  it("asks only when Meta allows it, through the normal reply path", async () => {
    const reply = (ask: boolean) => meta(() => Response.json({ permission: { status: "no_permission" }, actions: [{ action_name: "send_call_permission_request", can_perform_action: ask }, { action_name: "start_call", can_perform_action: false }] }));
    reply(false); await expect(askCallPermission(actor, chat)).rejects.toMatchObject({ statusCode: 409 }); expect(mocks.ask).not.toHaveBeenCalled();
    reply(true); expect(await getCallPermission(actor, chat)).toMatchObject({ canAsk: true, canCall: false });
    expect(String((fetch as ReturnType<typeof vi.fn>).mock.calls[0][0])).toContain(`user_wa_id=${phone}`);
    await askCallPermission(actor, chat);
    expect(mocks.ask).toHaveBeenCalledWith(expect.objectContaining({ tenantId, conversationId: chat, isHumanInboxReply: true, message: expect.objectContaining({ kind: "call_permission" }) }));
  });
  it("ignores calls started elsewhere on the number", async () => {
    await answered("wacid.elsewhere"); await status("wacid.elsewhere", "ACCEPTED"); await ended("wacid.elsewhere");
    expect(await prisma.whatsAppCallSession.count({ where: { tenantId } })).toBe(0);
  });
});
