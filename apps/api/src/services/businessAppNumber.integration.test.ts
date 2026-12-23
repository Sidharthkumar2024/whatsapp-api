import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { stampVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { ingestBusinessAppChange, requestBusinessAppSync, runBusinessAppFollowUps, startBusinessApp } from "./businessAppNumber.service";
import { ingestWhatsAppAccountUpdate } from "./whatsappAccountUpdate.service";
import { listNumbers } from "./wabaNumber.service";

describe.skipIf(process.env.NEXAFLOW_ACCOUNT_UPDATE_DB_TEST !== "1")("WhatsApp Business app numbers on isolated PostgreSQL", () => {
  const prefix = `business-app-fixture-${randomUUID()}`;
  const meta = vi.fn();
  let tenantId: string; let phoneId: string; let numberId: string; let wabaId: string; let n = 0;
  const person = "919000010001";
  const seconds = (hoursAgo: number) => String(Math.floor(Date.now() / 1000 - hoursAgo * 3600));
  const send = async (field: string, value: object) => runBusinessAppFollowUps(await ingestBusinessAppChange(field, { metadata: { phone_number_id: phoneId }, ...value }));
  const history = (messages: object[], progress = 50) => send("history", { history: [{ metadata: { phase: 0, chunk_order: 1, progress }, threads: [{ id: person, messages }] }] });
  const id = (name: string) => `wamid.${wabaId}.${name}`;
  const thread = () => prisma.conversation.findMany({ where: { tenantId }, include: { messages: { orderBy: { createdAt: "asc" } }, contact: true } });

  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !/^\/nexaflow_account_update_[a-z\d_]+$/.test(url.pathname)) throw new Error("An isolated local database is required.");
  });
  beforeEach(async () => {
    vi.stubGlobal("fetch", meta.mockReset().mockImplementation(async () => new Response(JSON.stringify({ request_id: "r" }), { status: 200 })));
    wabaId = `${Date.now()}${n += 1}`; phoneId = `${wabaId}1`;
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", contactLimit: 3, wabaId, metaBusinessId: stampVerifiedMetaBusinessId("300"), wabaPhoneNumber: phoneId, wabaDisplayPhoneNumber: "+91 90000 99999", wabaAccessToken: "fixture-secret-never-sent" } });
    tenantId = tenant.id;
    numberId = (await prisma.wabaNumber.create({ data: { tenantId, wabaId, phoneNumberId: phoneId, displayPhoneNumber: "+91 90000 99999", isPrimary: true } })).id;
  });
  afterEach(async () => { vi.unstubAllGlobals(); await prisma.tenant.deleteMany({ where: { name: prefix } }); });
  afterAll(() => prisma.$disconnect());

  it("asks Meta once for contacts and chats, and not again on a refresh", async () => {
    await startBusinessApp(tenantId, phoneId);
    await startBusinessApp(tenantId, phoneId);
    await Promise.all([requestBusinessAppSync(tenantId, numberId, "history"), requestBusinessAppSync(tenantId, numberId, "history")]);
    expect(meta.mock.calls.map(([, init]) => JSON.parse(init.body).sync_type)).toEqual(["smb_app_state_sync", "history"]);
    expect((await listNumbers(tenantId))[0].businessApp).toMatchObject({ contactsRequested: true, historyRequested: true, disconnectedAt: null });
  });

  it("frees a failed request for a retry, and refuses after 24 hours or for another workspace", async () => {
    meta.mockImplementation(async () => new Response("{}", { status: 500 }));
    await startBusinessApp(tenantId, phoneId);
    expect((await listNumbers(tenantId))[0].businessApp).toMatchObject({ contactsRequested: false, historyRequested: false });
    await expect(requestBusinessAppSync("another-workspace", numberId, "history")).rejects.toMatchObject({ statusCode: 404 });
    await prisma.wabaNumber.update({ where: { id: numberId }, data: { appConnectedAt: new Date(Date.now() - 25 * 3600_000) } });
    await expect(requestBusinessAppSync(tenantId, numberId, "history")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("adds phone contacts without consent, inside the plan limit, keeping names the team chose", async () => {
    await prisma.contact.createMany({ data: [{ tenantId, phoneNumber: "+919000010002", name: "VIP Asha", tags: [] }, { tenantId, phoneNumber: "+919000010003", name: "+919000010003", tags: [] }] });
    const entry = (phone_number: string, full_name: string, action = "add") => ({ type: "contact", action, contact: { phone_number, full_name } });
    await send("smb_app_state_sync", { state_sync: [entry("919000010002", "Asha"), entry("919000010003", "Ravi"), entry(person, "Meena"), entry("919000010005", "Over limit"), entry("919000010002", "Asha", "remove")] });
    const contacts = await prisma.contact.findMany({ where: { tenantId }, orderBy: { phoneNumber: "asc" } });
    expect(contacts.map(c => c.name)).toEqual(["Meena", "VIP Asha", "Ravi"]);
    expect(contacts[0].optedInAt).toBeNull();
    expect((await listNumbers(tenantId))[0].displayPhoneNumber).toBe("+91 90000 99999");
  });

  it("imports past chats once, read, in order, with the reply window closed", async () => {
    const messages = [
      { id: id("in"), from: person, timestamp: seconds(1), type: "text", text: { body: "Is it in stock?" } },
      { id: id("out"), from: "919000099999", timestamp: seconds(2), type: "text", text: { body: "Hello" }, history_context: { status: "READ" } },
      { id: id("gone"), from: person, timestamp: seconds(1), type: "revoke" },
    ];
    await history(messages, 100);
    await history(messages, 40);
    const [chat, ...others] = await thread();
    expect(others).toEqual([]);
    expect(chat.messages.map(m => [m.content, m.direction, m.status, m.sentFromApp])).toEqual([["Hello", "OUTBOUND", "READ", true], ["Is it in stock?", "INBOUND", "READ", false]]);
    expect(chat.messages.every(m => m.readAt)).toBe(true);
    expect(Date.now() - chat.lastInboundAt!.getTime()).toBeGreaterThanOrEqual(24 * 3600_000);
    expect(chat.agentId).toBeNull();
    expect((await prisma.wabaNumber.findUniqueOrThrow({ where: { id: numberId } })).appHistoryProgress).toBe(100);
    expect(await prisma.flowRun.count({ where: { tenantId } })).toBe(0);
  });

  it("honours STOP from past chats unless the customer agreed later", async () => {
    const text = (name: string, body: string, hours: number) => ({ id: id(name), from: person, timestamp: seconds(hours), type: "text", text: { body } });
    await history([text("stop", "STOP", 50), text("start", "START", 40)]);
    expect((await thread())[0].contact.optedOut).toBe(false);
    await history([text("stop2", "stop", 30)]);
    expect((await thread())[0].contact.optedOut).toBe(true);
  });

  it("records that the owner did not share past chats", async () => {
    await send("history", { history: [{ errors: [{ code: 2593109 }] }] });
    expect((await prisma.wabaNumber.findUniqueOrThrow({ where: { id: numberId } })).appHistoryDeclined).toBe(true);
  });

  it("shows a message typed on the phone once, as a human reply", async () => {
    const echo = { message_echoes: [{ id: id("echo"), from: "919000099999", to: person, timestamp: seconds(0), type: "text", text: { body: "On my way" } }] };
    await Promise.all([send("smb_message_echoes", echo), send("smb_message_echoes", echo)]).catch(() => undefined);
    await send("smb_message_echoes", echo);
    const [chat, ...others] = await thread();
    expect(others).toEqual([]);
    expect(chat.messages).toHaveLength(1);
    expect(chat.messages[0]).toMatchObject({ content: "On my way", direction: "OUTBOUND", status: "SENT", sentFromApp: true, inboxHumanReply: true });
    expect(chat.lastOutboundAt).not.toBeNull();
    expect(meta).not.toHaveBeenCalled();
  });

  it("ignores numbers nobody owns and malformed changes", async () => {
    expect(await ingestBusinessAppChange("smb_message_echoes", { metadata: { phone_number_id: "1" }, message_echoes: [{}] })).toEqual([]);
    expect(await ingestBusinessAppChange("history", null)).toEqual([]);
    expect(await thread()).toEqual([]);
  });

  it("marks only the named number when it is disconnected on the phone", async () => {
    await startBusinessApp(tenantId, phoneId);
    const other = await prisma.wabaNumber.create({ data: { tenantId, wabaId, phoneNumberId: `${wabaId}2`, displayPhoneNumber: "+91 90000 88888", onBusinessApp: true } });
    await prisma.wabaNumber.update({ where: { id: numberId }, data: { appConnectedAt: new Date(Date.now() - 3600_000) } });
    const result = await ingestWhatsAppAccountUpdate({ entryId: wabaId, timestamp: Number(seconds(0)), appId: "900", value: {
      event: "PARTNER_REMOVED", phone_number: "919000099999", waba_info: { waba_id: wabaId, owner_business_id: "300" }, disconnection_info: { reason: "ACCOUNT_DISCONNECTED", initiated_by: "USER" } } });
    expect(result).toBe("recorded");
    expect((await prisma.wabaNumber.findUniqueOrThrow({ where: { id: numberId } })).appDisconnectedAt).not.toBeNull();
    expect((await prisma.wabaNumber.findUniqueOrThrow({ where: { id: other.id } })).appDisconnectedAt).toBeNull();
    await expect(requestBusinessAppSync(tenantId, numberId, "history")).rejects.toMatchObject({ statusCode: 409 });
  });
});
