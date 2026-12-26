import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConversationChannel, prisma } from "@nexaflow/db";
vi.mock("./routing.service", () => ({ pickNextAgent: async () => null }));
// No real call to Meta from tests.
vi.mock("./socialContactName.service", () => ({ SOCIAL_CONTACT_LABEL: { FACEBOOK: "Messenger contact", INSTAGRAM: "Instagram contact" }, fillSocialContactName: vi.fn() }));
const events = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock("../lib/realtime", () => ({ emitToConversation: events.emit }));
import { ingestInboundChannelMessage } from "./channelIngest.service";

const prefix = `omni-fixture-${randomUUID()}`;
let tenantId = ""; let foreignTenantId = "";
const inbound = () => ({ tenantId, channel: ConversationChannel.INSTAGRAM, externalId: "same-sender", receivingAccountId: "IG1", providerMessageId: "same-provider-mid", text: "hi" });
describe.skipIf(process.env.NEXAFLOW_OMNI_DB_TEST !== "1")("Omnichannel ingestion on isolated PostgreSQL", () => {
  beforeEach(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !/^\/nexaflow_commerce_omni_[a-z\d_]+$/.test(url.pathname)) throw new Error("An isolated local omni database is required");
    events.emit.mockClear();
    tenantId = (await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", status: "ACTIVE" } })).id;
    await prisma.instagramAccount.create({ data: { tenantId, connected: true, igUserId: "IG1" } });
    await prisma.socialAccount.createMany({ data: [
      { tenantId, platform: "FACEBOOK", handle: "page1", externalId: "PAGE1", status: "CONNECTED" },
      { tenantId, platform: "FACEBOOK", handle: "page2", externalId: "PAGE2", status: "CONNECTED" },
    ] });
  });
  afterEach(async () => {
    for (const id of [tenantId, foreignTenantId].filter(Boolean)) {
      await prisma.instagramAccount.deleteMany({ where: { tenantId: id } }); await prisma.socialAccount.deleteMany({ where: { tenantId: id } });
      await prisma.tenant.deleteMany({ where: { id, name: prefix } });
    }
    tenantId = ""; foreignTenantId = "";
  });
  afterAll(() => prisma.$disconnect());

  it("persists three concurrent identical deliveries once with one contact and active thread", async () => {
    const result = await Promise.all([ingestInboundChannelMessage(inbound()), ingestInboundChannelMessage(inbound()), ingestInboundChannelMessage(inbound())]);
    expect(new Set(result.map(row => row.messageId)).size).toBe(1);
    expect(result.filter(row => row.duplicate)).toHaveLength(2);
    expect(await prisma.contact.count({ where: { tenantId } })).toBe(1);
    expect(await prisma.conversation.count({ where: { tenantId, isActive: true } })).toBe(1);
    expect(await prisma.message.count({ where: { conversation: { tenantId } } })).toBe(1);
    expect(events.emit).toHaveBeenCalledTimes(2);
  });

  it("keeps concurrent different messages on one Messenger thread", async () => {
    const input = { ...inbound(), channel: ConversationChannel.FACEBOOK, receivingAccountId: "PAGE1" };
    const result = await Promise.all([ingestInboundChannelMessage(input), ingestInboundChannelMessage({ ...input, providerMessageId: "different-mid" })]);
    expect(result[0].conversationId).toBe(result[1].conversationId);
    expect(await prisma.message.count({ where: { conversation: { tenantId } } })).toBe(2);
    expect(await prisma.conversation.count({ where: { tenantId, isActive: true } })).toBe(1);
  });

  it("separates identical sender/message IDs by receiving Page and channel", async () => {
    await ingestInboundChannelMessage(inbound());
    await ingestInboundChannelMessage({ ...inbound(), channel: ConversationChannel.FACEBOOK, receivingAccountId: "PAGE1" });
    await ingestInboundChannelMessage({ ...inbound(), channel: ConversationChannel.FACEBOOK, receivingAccountId: "PAGE2" });
    expect(await prisma.message.count({ where: { conversation: { tenantId } } })).toBe(3);
    expect(await prisma.contact.count({ where: { tenantId } })).toBe(3);
  });

  it("refuses ambiguous foreign ownership without writing any inbox data", async () => {
    foreignTenantId = (await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", status: "ACTIVE" } })).id;
    await prisma.instagramAccount.create({ data: { tenantId: foreignTenantId, connected: true, igUserId: "IG1" } });
    await expect(ingestInboundChannelMessage(inbound())).rejects.toMatchObject({ statusCode: 409 });
    expect(await prisma.contact.count({ where: { tenantId } })).toBe(0);
    expect(await prisma.message.count({ where: { conversation: { tenantId } } })).toBe(0);
  });
});
