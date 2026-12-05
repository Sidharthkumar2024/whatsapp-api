import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ send: vi.fn(), graph: vi.fn() }));
vi.mock("./conversationSend.service", () => ({ getReplySender: async () => ({ phoneNumberId: "55555", accessToken: "fixture-only-token" }) }));
vi.mock("./whatsapp/metaBilling", () => ({ resolveWhatsAppMessageBilling: async () => ({ metaBillingDirect: true }) }));
vi.mock("./whatsapp.service", () => ({ getWhatsAppProvider: async () => ({ key: "meta", sendProduct: m.send }) }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: async () => undefined, isChannelAvailable: async () => true }));
vi.mock("./billing.service", () => ({ assertCanAffordMessage: async () => undefined, debitMessage: async () => undefined }));
vi.mock("./sendThrottle.service", () => ({ assertCanSend: async () => undefined, recordSend: async () => undefined }));
vi.mock("./compliance.service", () => ({ enforceCompliance: async () => undefined, ComplianceScope: { REPLY: "REPLY" } }));
import { getInboxCommerceSend, listInboxCommerce, sendInboxCommerce } from "./inboxCommerce.service";

describe.skipIf(process.env.INBOX_COMMERCE_DB_TEST !== "1")("Inbox catalog commands on authorized local PostgreSQL", () => {
  const prefix = `inbox-commerce-fixture-${randomUUID()}`;
  let tenantId = ""; let userId = ""; let conversationId = ""; let catalogId = "";
  const scope = () => ({ tenantId, actorUserId: userId, conversationId });
  const input = () => ({ requestId: randomUUID(), catalogId, productId: "80001", kind: "PRODUCT" as const, body: "Verified fixture product." });
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("An explicitly authorized local database is required");
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", status: "ACTIVE", wabaId: "12345" } }); tenantId = tenant.id;
    const user = await prisma.user.create({ data: { tenantId, name: "Fixture operator", email: `${prefix}@example.test`, password: "fixture-not-a-login-password", role: "AGENT", status: "ACTIVE" } }); userId = user.id;
    const contact = await prisma.contact.create({ data: { tenantId, name: "Fixture contact", phoneNumber: `+1999${Date.now().toString().slice(-10)}` } });
    const conversation = await prisma.conversation.create({ data: { tenantId, contactId: contact.id, agentId: userId, channel: "WHATSAPP", lastInboundAt: new Date() } }); conversationId = conversation.id;
    const catalog = await prisma.commerceCatalog.create({ data: { tenantId, name: prefix, metaCatalogId: "70001", status: "CONNECTED" } }); catalogId = catalog.id;
    vi.stubGlobal("fetch", m.graph);
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    await prisma.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
    await prisma.conversation.update({ where: { id: conversationId }, data: { agentId: userId, lastInboundAt: new Date() } });
    await prisma.message.deleteMany({ where: { conversationId } });
    m.send.mockResolvedValue({ providerMessageId: `wamid.fixture.${randomUUID()}` });
    m.graph.mockImplementation(async (url: string) => Response.json(url.includes("/product_catalogs?") ? { data: [{ id: "70001" }] } : {
      id: "80001", retailer_id: "FIXTURE-SKU", name: "Fixture item", availability: "in stock", visibility: "published", product_catalog: { id: "70001" },
    }));
  });
  afterAll(async () => {
    if (tenantId) {
      await prisma.commerceCatalog.deleteMany({ where: { tenantId, name: prefix } });
      await prisma.tenant.deleteMany({ where: { id: tenantId, name: prefix } });
    }
    vi.unstubAllGlobals(); await prisma.$disconnect();
  });
  it("serializes simultaneous duplicate commands through the existing Message primary key", async () => {
    const command = input();
    const results = await Promise.all([sendInboxCommerce(scope(), command), sendInboxCommerce(scope(), command)]);
    expect(m.send).toHaveBeenCalledTimes(1);
    expect(results.some(result => result.outcome === "CONFIRMED")).toBe(true);
    expect(await prisma.message.count({ where: { conversationId } })).toBe(1);
    expect(await getInboxCommerceSend(scope(), command.requestId)).toMatchObject({ outcome: "CONFIRMED" });
  });
  it("retains an ambiguous send durably across repeated requests without resending", async () => {
    m.send.mockRejectedValue(new Error("Fixture timeout")); const command = input();
    expect(await sendInboxCommerce(scope(), command)).toMatchObject({ outcome: "UNCONFIRMED" });
    expect(await sendInboxCommerce(scope(), command)).toMatchObject({ outcome: "UNCONFIRMED" });
    expect(m.send).toHaveBeenCalledTimes(1);
    expect(await prisma.message.findFirst({ where: { conversationId } })).toMatchObject({ status: "PENDING", nativePayload: { outcome: "UNKNOWN" } });
  });
  it("enforces Agent assignment and tenant ownership with real database predicates", async () => {
    await prisma.conversation.update({ where: { id: conversationId }, data: { agentId: null } });
    await expect(listInboxCommerce(scope())).rejects.toMatchObject({ statusCode: 404 });
    await expect(listInboxCommerce({ ...scope(), tenantId: "foreign-tenant" })).rejects.toMatchObject({ statusCode: 403 });
    expect(m.graph).not.toHaveBeenCalled(); expect(m.send).not.toHaveBeenCalled();
  });
  it("stops before provider send if the actor is suspended during the live catalog check", async () => {
    const base = m.graph.getMockImplementation()!;
    m.graph.mockImplementation(async (url: string, args) => {
      if (!url.includes("product_catalogs")) await prisma.user.update({ where: { id: userId }, data: { status: "SUSPENDED" } });
      return base(url, args);
    });
    expect(await sendInboxCommerce(scope(), input())).toMatchObject({ outcome: "REJECTED" }); expect(m.send).not.toHaveBeenCalled();
    expect(await prisma.message.count({ where: { conversationId, status: "FAILED" } })).toBe(1);
  });
});
