import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ actor: vi.fn(), conversation: vi.fn(), features: vi.fn(), integrations: vi.fn(), integration: vi.fn(), oauth: vi.fn(), query: vi.fn(),
  find: vi.fn(), findUnique: vi.fn(), list: vi.fn(), create: vi.fn(), update: vi.fn(), conversationUpdate: vi.fn(), send: vi.fn(), eligibility: vi.fn(), plan: vi.fn(), owned: vi.fn(), remote: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { user: { findFirst: m.actor }, conversation: { update: m.conversationUpdate }, integration: { findFirst: m.integration, findMany: m.integrations },
  integrationObjectLink: { findUnique: m.findUnique, findUniqueOrThrow: m.findUnique, findFirst: m.find, findMany: m.list, create: m.create, update: m.update } } }));
vi.mock("./inboxCommerce.service", () => ({ conversationFor: m.conversation }));
vi.mock("./features.service", () => ({ getUserFeatures: m.features }));
vi.mock("./integrationEvents.service", () => ({ resolveShopifyOAuth: m.oauth, shopifyAdminQuery: m.query }));
vi.mock("./conversationSend.service", () => ({ sendConversationReply: m.send, checkConversationReplyEligibility: m.eligibility }));
vi.mock("./planIntegrationAccess.service", () => ({ assertIntegrationDispatchAllowed: m.plan, assertOwnedIntegrationDispatchAllowed: m.owned }));
import { checkInboxShopifyOffer, createInboxShopifyOffer, listInboxShopifyOffers, previewInboxShopifyOffer, shareInboxShopifyOffer, type OfferInput } from "./inboxShopifyOffers.service";
const scope = { tenantId: "tenant-a", actorUserId: "owner-a", conversationId: "chat-a" };
const input: OfferInput = { requestId: "b30d5e83-c20a-465d-ab42-80e600ca3403", integrationId: "store-a", code: "SAVE10", discountType: "PERCENTAGE", discountValue: 10, usageLimit: 1, endsAt: new Date(Date.now() + 86400000).toISOString() };
const integration = { id: "store-a", tenantId: "tenant-a", label: "Own store", config: {}, secretId: "secret-a", externalAccountLabel: "own-store.myshopify.com" };
const oauth = { domain: "own-store.myshopify.com", accessToken: "fixture-only-token", secretId: "secret-a" };
let stored: Record<string, unknown> | null;
let shared: Record<string, unknown> | null;
let currency: string; let authorized: boolean;
const snapshot = () => ({ ...input, currency, startsAt: new Date().toISOString(), domain: oauth.domain, conversationId: "chat-a" });
function node() { return { id: "gid://shopify/DiscountCodeNode/123", codeDiscount: { __typename: "DiscountCodeBasic", status: "ACTIVE", endsAt: input.endsAt,
  codes: { nodes: [{ code: input.code }] }, usageLimit: 1, appliesOncePerCustomer: true, context: { __typename: "DiscountBuyerSelectionAll", all: "ALL" }, customerGets: { value: { percentage: .1 }, items: { __typename: "AllDiscountItems" } } } }; }
beforeEach(() => {
  vi.resetAllMocks(); vi.stubEnv("SHOPIFY_CLIENT_SECRET", "fixture-only-discount-confirmation-secret"); stored = null; shared = null; currency = "INR"; authorized = true;
  m.actor.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: null }); m.conversation.mockResolvedValue({ id: "chat-a" }); m.features.mockResolvedValue({ integrations: true });
  m.integration.mockResolvedValue(integration); m.integrations.mockResolvedValue([integration]); m.oauth.mockResolvedValue(oauth); m.list.mockResolvedValue([]);
  m.findUnique.mockImplementation(async ({ where }) => where.integrationId_objectType_localId.objectType === "inbox_shopify_discount" ? stored : shared); m.find.mockImplementation(async () => stored);
  m.create.mockImplementation(async ({ data }) => { if (data.objectType !== "inbox_shopify_discount") { shared = { ...data, id: "share-a" }; return shared; } stored = { ...data, id: "offer-a" }; return stored; });
  m.update.mockImplementation(async ({ where, data }) => { if (where.id === "share-a") { shared = { ...shared, ...data }; return shared; } stored = { ...stored, ...data }; return stored; });
  m.send.mockImplementation(async ({ beforeWhatsAppSend }) => {
    await beforeWhatsAppSend?.();
    return { message: { id: "message-a" } };
  });
  m.query.mockImplementation(async (_oauth, query: string, _variables, _signal, beforeRequest?: () => Promise<void>) => {
    await beforeRequest?.();
    m.remote(query);
    return Response.json({ data: query.includes("InboxDiscountScopes")
    ? { shop: { currencyCode: currency }, currentAppInstallation: { accessScopes: authorized ? [{ handle: "write_discounts" }] : [{ handle: "read_products" }] } }
    : query.includes("InboxDiscountCreate") ? { discountCodeBasicCreate: { codeDiscountNode: { id: "gid://shopify/DiscountCodeNode/123" }, userErrors: [] } }
    : { codeDiscountNodeByCode: node() } });
  });
});
afterEach(() => vi.unstubAllEnvs());
async function create(values: OfferInput = input) { const preview = await previewInboxShopifyOffer(scope, values); return createInboxShopifyOffer(scope, { ...values, confirmationToken: preview.confirmationToken }); }

describe("provider-backed Inbox store offers", () => {
  it("exposes authorization upgrade readiness without granting scopes or creating anything", async () => {
    authorized = false; const result = await listInboxShopifyOffers(scope);
    expect(result).toMatchObject({ canManage: true, authorized: false, shopCurrency: "INR", integrationId: "store-a" }); expect(m.create).not.toHaveBeenCalled();
  });
  it("lets Agents use catalog separately while declining store-management offers", async () => {
    m.actor.mockResolvedValue({ role: "AGENT", customRole: null });
    expect(await listInboxShopifyOffers(scope)).toMatchObject({ canManage: false, stores: [] }); expect(m.query).not.toHaveBeenCalled();
    await expect(previewInboxShopifyOffer(scope, input)).rejects.toMatchObject({ statusCode: 403 });
  });
  it("denies a current custom permission trim before reading Shopify", async () => {
    m.actor.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: { tenantId: "tenant-a", permissions: ["integration:manage"] } });
    await expect(create()).rejects.toMatchObject({ statusCode: 403 }); expect(m.query).not.toHaveBeenCalled();
  });
  it("previews exact terms without external mutation, then creates only on explicit confirmation", async () => {
    const preview = await previewInboxShopifyOffer(scope, input);
    expect(preview).toMatchObject({ discountType: "PERCENTAGE", discountValue: 10, currency: "INR", oncePerCustomer: true }); expect(m.create).not.toHaveBeenCalled();
    const result = await createInboxShopifyOffer(scope, { ...input, confirmationToken: preview.confirmationToken });
    expect(result.outcome).toBe("CONFIRMED");
    const call = m.query.mock.calls.find(([, query]) => String(query).includes("InboxDiscountCreate"))!;
    expect(call[2]).toMatchObject({ input: { code: "SAVE10", customerGets: { value: { percentage: .1 }, items: { all: true } }, context: { all: "ALL" }, usageLimit: 1, appliesOncePerCustomer: true } });
    expect(m.send).not.toHaveBeenCalled();
  });
  it("uses verified shop currency for fixed amounts and sends the exact decimal value", async () => {
    const fixed = { ...input, discountType: "FIXED_AMOUNT" as const, discountValue: 12550 };
    const preview = await previewInboxShopifyOffer(scope, fixed); expect(preview.currency).toBe("INR");
    await createInboxShopifyOffer(scope, { ...fixed, confirmationToken: preview.confirmationToken });
    expect(m.query.mock.calls.find(([, query]) => String(query).includes("InboxDiscountCreate"))![2]).toMatchObject({ input: { customerGets: { value: { discountAmount: { amount: "125.50", appliesOnEachItem: false } } } } });
  });
  it.each(["JPY", "KWD"])("explicitly rejects unsupported fixed currency exponent for %s", async value => {
    currency = value;
    await expect(previewInboxShopifyOffer(scope, { ...input, discountType: "FIXED_AMOUNT", discountValue: 100 })).rejects.toMatchObject({ statusCode: 400 });
    expect(m.create).not.toHaveBeenCalled();
  });
  it("rejects a preview if verified shop currency changes before creation", async () => {
    const fixed = { ...input, discountType: "FIXED_AMOUNT" as const, discountValue: 1000 };
    const preview = await previewInboxShopifyOffer(scope, fixed); currency = "USD";
    await expect(createInboxShopifyOffer(scope, { ...fixed, confirmationToken: preview.confirmationToken })).rejects.toMatchObject({ statusCode: 409 });
    expect(m.create).not.toHaveBeenCalled();
  });
  it("rejects changed preview terms and never accepts an arbitrary caller currency", async () => {
    const preview = await previewInboxShopifyOffer(scope, input);
    await expect(createInboxShopifyOffer(scope, { ...input, discountValue: 30, confirmationToken: preview.confirmationToken })).rejects.toMatchObject({ statusCode: 409 });
    expect(m.create).not.toHaveBeenCalled();
  });
  it("rechecks actual write scope and the exact OAuth generation", async () => {
    authorized = false; await expect(create()).rejects.toMatchObject({ statusCode: 403 }); expect(m.create).not.toHaveBeenCalled();
    authorized = true; m.oauth.mockResolvedValueOnce(oauth).mockResolvedValue({ ...oauth, secretId: "rotated" });
    await expect(previewInboxShopifyOffer(scope, input)).rejects.toMatchObject({ statusCode: 409 });
  });
  it("returns the same creation reference without another mutation", async () => {
    const preview = await previewInboxShopifyOffer(scope, input); const command = { ...input, confirmationToken: preview.confirmationToken };
    const first = await createInboxShopifyOffer(scope, command); const mutationCount = () => m.query.mock.calls.filter(([, query]) => String(query).includes("InboxDiscountCreate")).length;
    expect(await createInboxShopifyOffer(scope, command)).toEqual(first); expect(mutationCount()).toBe(1);
  });
  it("holds ambiguous creation and never retries that command", async () => {
    const original = m.query.getMockImplementation()!;
    m.query.mockImplementation(async (oauth, query, vars, signal, beforeRequest) => {
      if (!String(query).includes("InboxDiscountCreate")) return original(oauth, query, vars, signal, beforeRequest);
      await beforeRequest?.(); throw new Error("Timeout");
    });
    const preview = await previewInboxShopifyOffer(scope, input); const command = { ...input, confirmationToken: preview.confirmationToken };
    expect(await createInboxShopifyOffer(scope, command)).toMatchObject({ outcome: "UNKNOWN" });
    expect(await createInboxShopifyOffer(scope, command)).toMatchObject({ outcome: "UNKNOWN" });
    expect(m.query.mock.calls.filter(([, query]) => String(query).includes("InboxDiscountCreate"))).toHaveLength(1);
  });
  it("separates mutation userErrors from acknowledgement", async () => {
    const original = m.query.getMockImplementation()!;
    m.query.mockImplementation(async (oauth, query, vars, signal, beforeRequest) => {
      if (!String(query).includes("InboxDiscountCreate")) return original(oauth, query, vars, signal, beforeRequest);
      await beforeRequest?.(); return Response.json({ data: { discountCodeBasicCreate: { userErrors: [{ message: "Code exists" }] } } });
    });
    expect(await create()).toMatchObject({ outcome: "REJECTED" }); expect(m.send).not.toHaveBeenCalled();
  });
  it("checks an unknown code against the current live terms before marking it shareable", async () => {
    stored = { id: "offer-a", tenantId: "tenant-a", integrationId: "store-a", remoteId: "pending:uuid", metadata: { outcome: "UNKNOWN", snapshot: snapshot() } };
    expect(await checkInboxShopifyOffer(scope, "offer-a")).toMatchObject({ outcome: "CONFIRMED", code: "SAVE10" }); expect(m.send).not.toHaveBeenCalled();
  });
  it("rejects changed store terms before sharing", async () => {
    stored = { id: "offer-a", tenantId: "tenant-a", integrationId: "store-a", remoteId: "gid://shopify/DiscountCodeNode/123", metadata: { outcome: "CONFIRMED", snapshot: snapshot() } };
    const original = m.query.getMockImplementation()!;
    m.query.mockImplementation((oauth, query, vars, signal) => String(query).includes("InboxDiscountByCode") ? Promise.resolve(Response.json({ data: { codeDiscountNodeByCode: { ...node(), codeDiscount: { ...node().codeDiscount, status: "EXPIRED" } } } })) : original(oauth, query, vars, signal));
    await expect(shareInboxShopifyOffer(scope, "offer-a", "share-uuid")).rejects.toMatchObject({ statusCode: 409 }); expect(m.send).not.toHaveBeenCalled();
  });
  it("shares a live verified offer only after a separate action and never repeats its share reference", async () => {
    stored = { id: "offer-a", tenantId: "tenant-a", integrationId: "store-a", remoteId: "gid://shopify/DiscountCodeNode/123", metadata: { outcome: "CONFIRMED", snapshot: snapshot() } };
    expect(await shareInboxShopifyOffer(scope, "offer-a", "share-uuid")).toEqual({ outcome: "CONFIRMED", messageId: "message-a" });
    expect(await shareInboxShopifyOffer(scope, "offer-a", "share-uuid")).toEqual({ outcome: "CONFIRMED", messageId: "message-a" });
    expect(m.send).toHaveBeenCalledTimes(1); expect(m.send).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", conversationId: "chat-a", body: expect.stringContaining("10% off all products with code SAVE10.") }));
    expect(m.conversationUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "chat-a" }, data: expect.objectContaining({ lastOutboundAt: expect.any(Date), slaBreachedAt: null }) }));
  });
  it("holds an ambiguous share without repeating the existing reference", async () => {
    stored = { id: "offer-a", tenantId: "tenant-a", integrationId: "store-a", remoteId: "gid://shopify/DiscountCodeNode/123", metadata: { outcome: "CONFIRMED", snapshot: snapshot() } };
    m.send.mockImplementation(async ({ beforeWhatsAppSend }) => { await beforeWhatsAppSend?.(); throw new Error("Provider timeout"); });
    expect(await shareInboxShopifyOffer(scope, "offer-a", "share-uuid")).toMatchObject({ outcome: "UNKNOWN" });
    expect(await shareInboxShopifyOffer(scope, "offer-a", "share-uuid")).toMatchObject({ outcome: "UNKNOWN" }); expect(m.send).toHaveBeenCalledTimes(1);
  });
  it("denies a plan-disallowed Shopify integration before any remote read or mutation", async () => {
    m.plan.mockRejectedValue(new Error("Shopify is not allowed by this plan"));
    await expect(previewInboxShopifyOffer(scope, input)).rejects.toThrow("not allowed"); expect(m.query).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled();
  });
  it("discards a completed preview read when the exact connection is disabled during the request", async () => {
    const original = m.query.getMockImplementation()!;
    m.query.mockImplementation(async (...args) => {
      const result = await original(...args);
      m.owned.mockRejectedValue(Object.assign(new Error("Connection disconnected"), { statusCode: 403 }));
      return result;
    });
    await expect(previewInboxShopifyOffer(scope, input)).rejects.toMatchObject({ statusCode: 403 });
    expect(m.owned).toHaveBeenCalledWith(scope.tenantId, input.integrationId, "SHOPIFY");
    expect(m.create).not.toHaveBeenCalled();
  });
  it.each(["disabled", "replaced"])("stops a connection %s after reservation before any Shopify mutation", async change => {
    const preview = await previewInboxShopifyOffer(scope, input);
    const reserve = m.create.getMockImplementation()!;
    m.create.mockImplementation(async (...args) => {
      const row = await reserve(...args);
      if (change === "disabled") m.owned.mockRejectedValue(Object.assign(new Error("Connection disconnected"), { statusCode: 403 }));
      else m.oauth.mockResolvedValue({ ...oauth, secretId: "replacement-secret" });
      return row;
    });
    const command = { ...input, confirmationToken: preview.confirmationToken };
    expect(await createInboxShopifyOffer(scope, command)).toMatchObject({ outcome: "REJECTED" });
    expect(await createInboxShopifyOffer(scope, command)).toMatchObject({ outcome: "REJECTED" });
    expect(m.remote.mock.calls.some(([query]) => String(query).includes("InboxDiscountCreate"))).toBe(false);
  });
  it.each(["disabled", "replaced"])("stops a connection %s during share preparation without sending", async change => {
    stored = { id: "offer-a", tenantId: "tenant-a", integrationId: "store-a", remoteId: "gid://shopify/DiscountCodeNode/123", metadata: { outcome: "CONFIRMED", snapshot: snapshot() } };
    m.eligibility.mockImplementation(async () => {
      if (change === "disabled") m.owned.mockRejectedValue(Object.assign(new Error("Connection disconnected"), { statusCode: 403 }));
      else m.oauth.mockResolvedValue({ ...oauth, secretId: "replacement-secret" });
    });
    expect(await shareInboxShopifyOffer(scope, "offer-a", "share-uuid")).toMatchObject({ outcome: "REJECTED" });
    expect(m.send).not.toHaveBeenCalled();
  });
  it.each(["disabled", "replaced", "permission revoked"])("rechecks a connection %s at the final reply boundary without provider writes", async change => {
    stored = { id: "offer-a", tenantId: "tenant-a", integrationId: "store-a", remoteId: "gid://shopify/DiscountCodeNode/123", metadata: { outcome: "CONFIRMED", snapshot: snapshot() } };
    const providerWrite = vi.fn();
    m.send.mockImplementation(async ({ beforeWhatsAppSend }) => {
      if (change === "disabled") m.owned.mockRejectedValue(Object.assign(new Error("Connection disconnected"), { statusCode: 403 }));
      else if (change === "replaced") m.oauth.mockResolvedValue({ ...oauth, secretId: "replacement-secret" });
      else m.actor.mockResolvedValue({ role: "AGENT", customRole: null });
      await beforeWhatsAppSend();
      providerWrite();
      return { message: { id: "message-a" } };
    });
    expect(await shareInboxShopifyOffer(scope, "offer-a", "share-uuid")).toMatchObject({ outcome: "REJECTED" });
    expect(providerWrite).not.toHaveBeenCalled();
    m.actor.mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: null });
    expect(await shareInboxShopifyOffer(scope, "offer-a", "share-uuid")).toMatchObject({ outcome: "REJECTED" });
    expect(m.send).toHaveBeenCalledTimes(1);
  });
});
