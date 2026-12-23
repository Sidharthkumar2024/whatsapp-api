import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ actor: vi.fn(), conversation: vi.fn(), catalogs: vi.fn(), catalog: vi.fn(), findMessage: vi.fn(), createMessage: vi.fn(), updateMessage: vi.fn(), updateConversation: vi.fn(),
  sender: vi.fn(), billing: vi.fn(), provider: vi.fn(), sendCatalog: vi.fn(), sendProduct: vi.fn(), sendCollection: vi.fn(), graph: vi.fn(), afford: vi.fn(), throttle: vi.fn(), debit: vi.fn(), record: vi.fn(), compliance: vi.fn(), channel: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { user: { findFirst: m.actor }, conversation: { findFirst: m.conversation, update: m.updateConversation },
  commerceCatalog: { findMany: m.catalogs, findFirst: m.catalog }, message: { findFirst: m.findMessage, create: m.createMessage, update: m.updateMessage } } }));
vi.mock("./conversationSend.service", () => ({ getReplySender: m.sender }));
vi.mock("./whatsapp/metaBilling", () => ({ resolveWhatsAppMessageBilling: m.billing }));
vi.mock("./whatsapp.service", () => ({ getWhatsAppProvider: m.provider }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: m.channel, isChannelAvailable: vi.fn() }));
vi.mock("./billing.service", () => ({ assertCanAffordMessage: m.afford, debitMessage: m.debit }));
vi.mock("./sendThrottle.service", () => ({ assertCanSend: m.throttle, recordSend: m.record }));
vi.mock("./compliance.service", () => ({ enforceCompliance: m.compliance, ComplianceScope: { REPLY: "REPLY" } }));
import { getInboxCommerceSend, listInboxCommerce, sendInboxCommerce } from "./inboxCommerce.service";

const scope = { tenantId: "tenant-a", conversationId: "chat-a", actorUserId: "agent-a" };
const input = { requestId: "dcd2a060-a882-4c40-a2e7-ddc7c304033f", catalogId: "catalog-a", productId: "80001", kind: "PRODUCT" as const, body: "Here are the product details." };
const actor = { role: "AGENT", assignedTeamId: null, customRole: null };
const conversation = { id: "chat-a", tenantId: "tenant-a", channel: "WHATSAPP", agentId: "agent-a", wabaNumberId: "number-a", lastInboundAt: new Date(),
  contact: { id: "contact-a", phoneNumber: "+919900000001", optedOut: false }, wabaNumber: { tenantId: "tenant-a", wabaId: "12345", status: "ACTIVE", isPrimary: false }, tenant: { status: "ACTIVE", wabaId: "98765", parentTenant: null } };
const product = { id: "80001", retailer_id: "EXACT-SKU", name: "Blue shirt", price: "900.00 INR", availability: "in stock", visibility: "published", product_catalog: { id: "70001" }, image_url: "https://cdn.example.test/shirt.jpg" };
let stored: { id: string; status: string; nativePayload: Record<string, unknown>; failureReason: string | null } | null;
beforeEach(() => {
  vi.resetAllMocks(); stored = null; vi.stubGlobal("fetch", m.graph);
  m.actor.mockResolvedValue(actor); m.conversation.mockResolvedValue(conversation);
  m.sender.mockResolvedValue({ phoneNumberId: "55555", accessToken: "number-a-token" }); m.billing.mockResolvedValue({ metaBillingDirect: false });
  m.provider.mockResolvedValue({ key: "meta", sendCatalog: m.sendCatalog, sendProduct: m.sendProduct, sendMpm: m.sendCollection });
  m.catalogs.mockResolvedValue([{ id: "catalog-a", name: "Own catalog", metaCatalogId: "70001" }]); m.catalog.mockResolvedValue({ id: "catalog-a" });
  m.graph.mockImplementation(async (url: string) => Response.json(url.includes("/product_catalogs?") ? { data: [{ id: "70001" }] } : url.includes("/products?") ? { data: [product] } : product));
  m.findMessage.mockImplementation(async () => stored);
  m.createMessage.mockImplementation(async ({ data }) => { stored = { ...data, failureReason: null }; return stored; });
  m.updateMessage.mockImplementation(async ({ data }) => { stored = { ...stored!, ...data }; return stored; });
  m.sendCatalog.mockResolvedValue({ providerMessageId: "wamid.catalog" }); m.sendProduct.mockResolvedValue({ providerMessageId: "wamid.product" });
  m.sendCollection.mockResolvedValue({ providerMessageId: "wamid.collection" });
});
afterEach(() => vi.unstubAllGlobals());

describe("conversation catalog boundary", () => {
  it("verifies the conversation number's WABA and exposes only live associated products", async () => {
    const result = await listInboxCommerce(scope);
    expect(result.catalogs).toEqual([{ id: "catalog-a", name: "Own catalog" }]);
    expect(result.products).toMatchObject([{ id: "80001", retailerId: "EXACT-SKU", title: "Blue shirt", priceLabel: "900.00 INR", available: true }]);
    expect(m.conversation).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "chat-a", tenantId: "tenant-a", contact: { tenantId: "tenant-a" }, agentId: "agent-a" }) }));
    expect(m.graph).toHaveBeenCalledWith(expect.stringContaining("/12345/product_catalogs?"), expect.objectContaining({ headers: { Authorization: "Bearer number-a-token" }, redirect: "error" }));
    expect(m.catalogs).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", status: "CONNECTED", metaCatalogId: { in: ["70001"] } } }));
    expect(m.sendProduct).not.toHaveBeenCalled();
  });
  it("never follows provider pagination URLs and removes unsafe thumbnails or malformed products", async () => {
    m.graph.mockImplementation(async (url: string) => Response.json(url.includes("/product_catalogs?") ? { data: [{ id: "70001" }] } : { data: [
      { ...product, image_url: "javascript:alert(1)" }, { ...product, id: "foreign/../../path" }, { ...product, id: "80002", price: undefined, availability: "out of stock" },
    ], paging: { next: "https://attacker.example.test/?token=secret", cursors: { after: "opaque-cursor" } } }));
    const result = await listInboxCommerce(scope, { after: "untrusted+cursor" });
    expect(result.products).toHaveLength(2); expect(result.products[0].imageUrl).toBeNull();
    expect(result.products[1]).toMatchObject({ priceLabel: null, available: false }); expect(result.nextCursor).toBe("opaque-cursor");
    expect(m.graph.mock.calls.every(([url]) => String(url).startsWith("https://graph.facebook.com/"))).toBe(true);
  });
  it("rejects foreign or unassigned conversations before provider reads", async () => {
    m.conversation.mockResolvedValue(null); await expect(listInboxCommerce(scope)).rejects.toMatchObject({ statusCode: 404 }); expect(m.graph).not.toHaveBeenCalled();
  });
  it("applies current custom number scope and denies a trimmed reply permission", async () => {
    m.actor.mockResolvedValue({ ...actor, role: "TEAM_LEAD", assignedTeamId: "team-a", customRole: { tenantId: "tenant-a", permissions: ["conversation:read", "conversation:reply"], chatScope: "team", numberIds: ["number-a"] } });
    await listInboxCommerce(scope);
    expect(m.conversation.mock.calls[0][0].where.AND).toEqual([{ OR: [{ agentId: "agent-a" }, { teamId: "team-a" }] }, { channel: { not: "TELEGRAM" }, OR: [{ wabaNumberId: { in: ["number-a"] } }, { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: { in: ["number-a"] }, isPrimary: true } } } }] }]);
    m.actor.mockResolvedValue({ ...actor, customRole: { tenantId: "tenant-a", permissions: ["conversation:read"], chatScope: "all", numberIds: [] } });
    m.graph.mockClear(); await expect(listInboxCommerce(scope)).rejects.toMatchObject({ statusCode: 403 }); expect(m.graph).not.toHaveBeenCalled();
  });
  it.each([
    { wabaNumber: { ...conversation.wabaNumber, status: "DISABLED" } }, { wabaNumber: { ...conversation.wabaNumber, tenantId: "foreign" } },
    { wabaNumber: { ...conversation.wabaNumber, wabaId: null } }, { tenant: { ...conversation.tenant, parentTenant: { status: "SUSPENDED" } } },
  ])("rejects an unavailable or unbound sender (%j)", async patch => {
    m.conversation.mockResolvedValue({ ...conversation, ...patch }); await expect(listInboxCommerce(scope)).rejects.toBeDefined(); expect(m.graph).not.toHaveBeenCalled();
  });
  it("does not offer a catalog on a provider without this verified Meta transport", async () => {
    m.provider.mockResolvedValue({ key: "twilio" }); await expect(listInboxCommerce(scope)).rejects.toMatchObject({ statusCode: 400 }); expect(m.graph).not.toHaveBeenCalled();
  });
  it("rejects a catalog that is not associated with this number", async () => {
    await expect(listInboxCommerce(scope, { catalogId: "foreign" })).rejects.toMatchObject({ statusCode: 404 });
    expect(m.graph).toHaveBeenCalledTimes(1);
  });
  it.each([{ contact: { ...conversation.contact, optedOut: true } }, { lastInboundAt: new Date(Date.now() - 25 * 3600000) }])("rejects opt-out and expired replies before reading Meta (%j)", async patch => {
    m.conversation.mockResolvedValue({ ...conversation, ...patch }); await expect(sendInboxCommerce(scope, input)).rejects.toMatchObject({ statusCode: 400 });
    expect(m.graph).not.toHaveBeenCalled(); expect(m.createMessage).not.toHaveBeenCalled();
  });
  it("sends one product from the bound catalog and persists acknowledged Sent, not Delivered", async () => {
    expect(await sendInboxCommerce(scope, input)).toMatchObject({ outcome: "CONFIRMED" });
    expect(m.sendProduct).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ phoneNumberId: "55555", accessToken: "number-a-token", to: "919900000001", catalogId: "70001", productRetailerId: "EXACT-SKU" }));
    expect(stored).toMatchObject({ status: "SENT", nativePayload: { outcome: "CONFIRMED", requestId: input.requestId } });
    expect(m.debit).toHaveBeenCalledWith("tenant-a", "wamid.product", expect.objectContaining({ metaBillingDirect: false }));
  });
  it("sends a full catalog using a product verified in that exact catalog as its thumbnail", async () => {
    await sendInboxCommerce(scope, { ...input, kind: "CATALOG" });
    expect(m.sendCatalog).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ phoneNumberId: "55555", thumbnailProductId: "EXACT-SKU" }));
    expect(m.sendProduct).not.toHaveBeenCalled();
  });
  it("verifies every selected product and sends a bounded native collection with its optional footer", async () => {
    m.graph.mockImplementation(async (url: string) => Response.json(url.includes("/product_catalogs?") ? { data: [{ id: "70001" }] }
      : { ...product, id: new URL(url).pathname.split("/").pop(), retailer_id: url.includes("80002") ? "SECOND-SKU" : "EXACT-SKU" }));
    await sendInboxCommerce(scope, { ...input, kind: "COLLECTION", productIds: ["80001", "80002"], footer: "Studio team" });
    expect(m.sendCollection).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ catalogId: "70001", footer: "Studio team", sections: [{ title: "Selected products", productRetailerIds: ["EXACT-SKU", "SECOND-SKU"] }] }));
  });
  it("rejects a provider product response whose exact item ID does not match the requested item", async () => {
    m.graph.mockImplementation(async (url: string) => Response.json(url.includes("/product_catalogs?") ? { data: [{ id: "70001" }] } : { ...product, id: "99999" }));
    await expect(sendInboxCommerce(scope, input)).rejects.toMatchObject({ statusCode: 400 }); expect(m.sendProduct).not.toHaveBeenCalled();
  });
  it.each([{ product_catalog: { id: "foreign" } }, { availability: "out of stock" }, { visibility: "staging" }])("rejects changed or foreign Meta products before allocating a command (%j)", async patch => {
    m.graph.mockImplementation(async (url: string) => Response.json(url.includes("/product_catalogs?") ? { data: [{ id: "70001" }] } : { ...product, ...patch }));
    await expect(sendInboxCommerce(scope, input)).rejects.toMatchObject({ statusCode: 400 }); expect(m.createMessage).not.toHaveBeenCalled(); expect(m.sendProduct).not.toHaveBeenCalled();
  });
  it("retains a durable rejected command when actor permission changes during preflight", async () => {
    m.actor.mockResolvedValueOnce(actor).mockResolvedValue(null);
    expect(await sendInboxCommerce(scope, input)).toMatchObject({ outcome: "REJECTED" }); expect(m.sendProduct).not.toHaveBeenCalled(); expect(stored?.status).toBe("FAILED");
  });
  it("stops a send if its number credentials rotate after the provider read", async () => {
    m.sender.mockResolvedValueOnce({ phoneNumberId: "55555", accessToken: "number-a-token" }).mockResolvedValue({ phoneNumberId: "55555", accessToken: "rotated-token" });
    expect(await sendInboxCommerce(scope, input)).toMatchObject({ outcome: "REJECTED" }); expect(m.sendProduct).not.toHaveBeenCalled();
  });
  it("returns the same confirmed command without another provider call and rejects reusing its UUID for changed text", async () => {
    const first = await sendInboxCommerce(scope, input); m.graph.mockClear();
    expect(await sendInboxCommerce(scope, input)).toEqual(first); expect(m.graph).not.toHaveBeenCalled(); expect(m.sendProduct).toHaveBeenCalledTimes(1);
    await expect(sendInboxCommerce(scope, { ...input, body: "Changed text" })).rejects.toMatchObject({ statusCode: 409 });
  });
  it("holds an ambiguous send for review and never retries its UUID", async () => {
    m.sendProduct.mockRejectedValue(new Error("Provider timeout"));
    const first = await sendInboxCommerce(scope, input);
    expect(first).toMatchObject({ outcome: "UNCONFIRMED" }); expect(stored).toMatchObject({ status: "PENDING", nativePayload: { outcome: "UNKNOWN" } });
    expect(await sendInboxCommerce(scope, input)).toEqual(first); expect(m.sendProduct).toHaveBeenCalledTimes(1); expect(m.debit).not.toHaveBeenCalled();
    expect(await getInboxCommerceSend(scope, input.requestId)).toEqual(first);
  });
  it("treats an absent provider acknowledgement as unconfirmed", async () => {
    m.sendProduct.mockResolvedValue({ providerMessageId: "" }); expect(await sendInboxCommerce(scope, input)).toMatchObject({ outcome: "UNCONFIRMED" });
  });
});
