import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, type UserRole } from "@nexaflow/shared";
import { getUserFeatures } from "./features.service";
import { resolveShopifyOAuth, shopifyAdminQuery } from "./integrationEvents.service";
import { conversationFor, type InboxCommerceScope } from "./inboxCommerce.service";
import { sendConversationReply, checkConversationReplyEligibility } from "./conversationSend.service";
import { assertIntegrationDispatchAllowed, assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";

const objectType = "inbox_shopify_discount";
const scopesQuery = "query InboxDiscountScopes { shop { currencyCode } currentAppInstallation { accessScopes { handle } } }";
const discountFields = `id codeDiscount { __typename ... on DiscountCodeBasic { title status startsAt endsAt usageLimit appliesOncePerCustomer context { __typename ... on DiscountBuyerSelectionAll { all } }
  codes(first: 2) { nodes { code } } customerGets { value { ... on DiscountPercentage { percentage } ... on DiscountAmount { amount { amount currencyCode } appliesOnEachItem } } items { __typename } } } }`;
const verifyQuery = `query InboxDiscountByCode($code: String!) { codeDiscountNodeByCode(code: $code) { ${discountFields} } }`;
const createMutation = `mutation InboxDiscountCreate($input: DiscountCodeBasicInput!) { discountCodeBasicCreate(basicCodeDiscount: $input) { codeDiscountNode { id } userErrors { field message code } } }`;
type OAuth = NonNullable<Awaited<ReturnType<typeof resolveShopifyOAuth>>>;
export interface OfferInput { requestId: string; integrationId: string; code: string; discountType: "PERCENTAGE" | "FIXED_AMOUNT"; discountValue: number; usageLimit: number; endsAt: string }
type Snapshot = { code: string; discountType: OfferInput["discountType"]; discountValue: number; currency: string; usageLimit: number; endsAt: string; startsAt: string; domain: string; conversationId: string };
type Metadata = { outcome: "PENDING" | "CONFIRMED" | "REJECTED" | "UNKNOWN"; requestHash: string; snapshot: Snapshot; error?: string; messageId?: string };
const changed = () => new ApiError(ErrorCodes.CONFLICT, 409, "The store connection or permissions changed. Reload Offers before continuing.");
function quotePayload(scope: InboxCommerceScope, input: OfferInput, currency: string, domain: string) {
  return JSON.stringify([scope.tenantId, scope.actorUserId, scope.conversationId, input.integrationId, input.requestId, input.code, input.discountType, input.discountValue, input.usageLimit, input.endsAt, currency, domain]);
}
function quote(scope: InboxCommerceScope, input: OfferInput, currency: string, domain: string) {
  const payload = Buffer.from(JSON.stringify({ value: quotePayload(scope, input, currency, domain), expires: Date.now() + 300000 })).toString("base64url");
  const key = process.env.SHOPIFY_CLIENT_SECRET?.trim();
  if (!key) throw changed();
  return `${payload}.${createHmac("sha256", key).update(payload).digest("base64url")}`;
}
function verifyQuote(scope: InboxCommerceScope, input: OfferInput, token: string, currency: string, domain: string) {
  try {
    const [payload, signature] = token.split(".");
    const key = process.env.SHOPIFY_CLIENT_SECRET?.trim();
    if (!key || !payload || !signature || token.length > 4096) throw changed();
    const expected = createHmac("sha256", key).update(payload).digest(); const supplied = Buffer.from(signature, "base64url");
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) throw changed();
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (parsed.expires <= Date.now() || parsed.value !== quotePayload(scope, input, currency, domain)) throw changed();
  } catch { throw new ApiError(ErrorCodes.CONFLICT, 409, "The offer preview expired or its store currency or terms changed. Review the discount again."); }
}

async function manager(scope: InboxCommerceScope, strict = true) {
  await conversationFor(scope);
  const user = await prisma.user.findFirst({ where: { id: scope.actorUserId, tenantId: scope.tenantId, status: "ACTIVE", tenant: { status: "ACTIVE" } },
    select: { role: true, customRole: { select: { tenantId: true, permissions: true } } } });
  const required = [Permissions.INTEGRATION_MANAGE, Permissions.COMMERCE_MANAGE];
  const allowed = Boolean(user && required.every(permission => RolePermissions[user.role as UserRole]?.includes(permission) &&
    (!user.customRole || user.customRole.tenantId === scope.tenantId && user.customRole.permissions.includes(permission))));
  if (!allowed && strict) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Creating and sharing store offers requires integration and commerce management permission.");
  const features = await getUserFeatures(scope.tenantId, scope.actorUserId);
  if (!features.integrations && strict) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Store integrations are unavailable for this account.");
  return allowed && features.integrations;
}
async function connection(scope: InboxCommerceScope, integrationId: string) {
  await assertIntegrationDispatchAllowed(scope.tenantId, "SHOPIFY");
  const integration = await prisma.integration.findFirst({ where: { id: integrationId, tenantId: scope.tenantId, provider: "SHOPIFY", authMethod: "OAUTH", status: "CONNECTED", tenant: { status: "ACTIVE" } },
    select: { id: true, tenantId: true, config: true, secretId: true, label: true, externalAccountLabel: true } });
  if (!integration) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Shopify store not found.");
  const oauth = await resolveShopifyOAuth({ ...integration, integrationId: integration.id }, AbortSignal.timeout(10_000));
  if (!oauth) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect Shopify using the verified store authorization.");
  return { integration, oauth };
}
async function query(oauth: OAuth, operation: string, variables: Record<string, unknown>, beforeRequest?: () => Promise<void>) {
  const response = await shopifyAdminQuery(oauth, operation, variables, AbortSignal.timeout(15_000), beforeRequest);
  const body = await response.json().catch(() => null) as { data?: Record<string, unknown>; errors?: unknown[] } | null;
  if (!response.ok || !body?.data || body.errors?.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Shopify did not confirm this operation. Check the store connection and discount permissions.");
  return body.data;
}
async function discountAccess(oauth: OAuth) {
  const data = await query(oauth, scopesQuery, {});
  const installation = data.currentAppInstallation as { accessScopes?: Array<{ handle?: unknown }> } | null;
  const currency = (data.shop as { currencyCode?: unknown } | undefined)?.currencyCode;
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Shopify did not confirm the store currency.");
  return { authorized: Boolean(installation?.accessScopes?.some(scope => scope.handle === "write_discounts")), currency };
}
async function currentConnection(scope: InboxCommerceScope, integrationId: string, oauth: OAuth) {
  await manager(scope);
  const current = await connection(scope, integrationId);
  if (current.oauth.domain !== oauth.domain || current.oauth.secretId !== oauth.secretId || current.oauth.accessToken !== oauth.accessToken) throw changed();
  await assertOwnedIntegrationDispatchAllowed(scope.tenantId, integrationId, "SHOPIFY");
  return current;
}
const metadataOf = (value: unknown) => value as Metadata;
function outcome(row: { id: string; remoteId: string; metadata: unknown }) {
  const data = metadataOf(row.metadata);
  return { offerId: row.id, outcome: data.outcome, error: data.error ?? null, ...data.snapshot, messageId: data.messageId ?? null };
}
function terms(input: OfferInput, domain: string, conversationId: string, currency: string): Snapshot {
  const until = new Date(input.endsAt).getTime();
  if (!/^[A-Z0-9][A-Z0-9_-]{3,29}$/.test(input.code) || !Number.isInteger(input.discountValue) || input.discountValue < 1 ||
      (input.discountType === "PERCENTAGE" ? input.discountValue > 90 : input.discountValue > 100_000_000) ||
      !Number.isInteger(input.usageLimit) || input.usageLimit < 1 || input.usageLimit > 100 || !Number.isFinite(until) ||
      until < Date.now() + 3600000 || until > Date.now() + 30 * 86400000) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Use a 4–30 character code, a valid discount, 1–100 total uses, and an expiry between one hour and 30 days.");
  }
  if (input.discountType === "FIXED_AMOUNT" && new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits !== 2) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Fixed offers currently support store currencies with two decimal places.");
  }
  return { code: input.code, discountType: input.discountType, discountValue: input.discountValue, currency, usageLimit: input.usageLimit, endsAt: new Date(until).toISOString(), startsAt: new Date().toISOString(), domain, conversationId };
}
function verifiedDiscount(node: unknown, snapshot: Snapshot, requireActive: boolean) {
  const item = node as { id?: string; codeDiscount?: { __typename?: string; status?: string; endsAt?: string; startsAt?: string; usageLimit?: number; appliesOncePerCustomer?: boolean; context?: { __typename?: string; all?: string };
    codes?: { nodes?: Array<{ code?: string }> }; customerGets?: { value?: { percentage?: number; amount?: { amount?: string; currencyCode?: string }; appliesOnEachItem?: boolean }; items?: { __typename?: string } } } } | null;
  const discount = item?.codeDiscount;
  const value = discount?.customerGets?.value;
  const correctValue = snapshot.discountType === "PERCENTAGE" ? Math.abs((value?.percentage ?? -1) - snapshot.discountValue / 100) < .000001
    : value?.amount?.currencyCode === snapshot.currency && value.appliesOnEachItem === false && /^\d+(?:\.\d{1,2})?$/.test(value.amount?.amount ?? "") && Math.round(Number(value.amount?.amount) * 100) === snapshot.discountValue;
  if (!item?.id?.startsWith("gid://shopify/DiscountCodeNode/") || discount?.__typename !== "DiscountCodeBasic" ||
      !discount.codes?.nodes?.some(row => row.code === snapshot.code) || !correctValue ||
      discount.customerGets?.items?.__typename !== "AllDiscountItems" || discount.context?.__typename !== "DiscountBuyerSelectionAll" || discount.context.all !== "ALL" || discount.usageLimit !== snapshot.usageLimit || !discount.appliesOncePerCustomer ||
      new Date(discount.endsAt ?? "").getTime() !== new Date(snapshot.endsAt).getTime() ||
      requireActive && (discount.status !== "ACTIVE" || new Date(discount.endsAt ?? "").getTime() <= Date.now())) throw new ApiError(ErrorCodes.BAD_REQUEST, 409, "The saved offer is unavailable or its Shopify terms changed. Check it in the store before sharing.");
  return item.id;
}

export async function listInboxShopifyOffers(scope: InboxCommerceScope, integrationId?: string) {
  const allowed = await manager(scope, false);
  if (!allowed) return { canManage: false, stores: [], integrationId: null, authorized: false, offers: [], reason: "Store offers require integration and commerce management permission." };
  const stores = await prisma.integration.findMany({ where: { tenantId: scope.tenantId, provider: "SHOPIFY", authMethod: "OAUTH", status: "CONNECTED" },
    select: { id: true, label: true, externalAccountLabel: true }, orderBy: { label: "asc" }, take: 20 });
  const selected = integrationId ? stores.find(store => store.id === integrationId) : stores[0];
  if (integrationId && !selected) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Shopify store not found.");
  if (!selected) return { canManage: true, stores: [], integrationId: null, authorized: false, offers: [], reason: "Connect a Shopify store before creating an offer." };
  const { oauth } = await connection(scope, selected.id);
  const { authorized, currency } = await discountAccess(oauth);
  const offers = await prisma.integrationObjectLink.findMany({ where: { tenantId: scope.tenantId, integrationId: selected.id, objectType },
    select: { id: true, remoteId: true, metadata: true }, orderBy: { createdAt: "desc" }, take: 25 });
  const shares = await prisma.integrationObjectLink.findMany({ where: { tenantId: scope.tenantId, integrationId: selected.id,
    objectType: `inbox_shopify_offer_share:${scope.conversationId}` }, select: { contentHash: true, metadata: true }, orderBy: { createdAt: "desc" }, take: 100 });
  await currentConnection(scope, selected.id, oauth);
  return { canManage: true, stores: stores.map(store => ({ id: store.id, name: store.label })), integrationId: selected.id, shopDomain: oauth.domain, shopCurrency: currency, authorized,
    offers: offers.map(row => ({ ...outcome(row), shareOutcome: metadataOf(shares.find(share => share.contentHash === row.id)?.metadata ?? {}).outcome ?? null })), reason: authorized ? null : "Authorize discount access to create and verify store offers. Your existing product and order connection remains available." };
}
export async function previewInboxShopifyOffer(scope: InboxCommerceScope, input: OfferInput) {
  await manager(scope);
  const { oauth } = await connection(scope, input.integrationId);
  const access = await discountAccess(oauth);
  if (!access.authorized) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Authorize Shopify discount access first.");
  const snapshot = terms(input, oauth.domain, scope.conversationId, access.currency);
  await currentConnection(scope, input.integrationId, oauth);
  return { ...snapshot, requestId: input.requestId, integrationId: input.integrationId, appliesTo: "All products and all customers", oncePerCustomer: true,
    confirmationToken: quote(scope, input, snapshot.currency, snapshot.domain) };
}
export async function createInboxShopifyOffer(scope: InboxCommerceScope, input: OfferInput & { confirmationToken: string }) {
  await manager(scope);
  const requestHash = createHash("sha256").update(JSON.stringify([scope.conversationId, input.code, input.discountType, input.discountValue, input.usageLimit, input.endsAt])).digest("hex");
  const previous = await prisma.integrationObjectLink.findUnique({ where: { integrationId_objectType_localId: { integrationId: input.integrationId, objectType, localId: input.requestId } } });
  if (previous) {
    if (previous.tenantId !== scope.tenantId || metadataOf(previous.metadata).requestHash !== requestHash) throw changed();
    return outcome(previous);
  }
  const { oauth } = await connection(scope, input.integrationId);
  const preview = await previewInboxShopifyOffer(scope, input);
  verifyQuote(scope, input, input.confirmationToken, preview.currency, preview.domain);
  const snapshot: Snapshot = { code: preview.code, discountType: preview.discountType, discountValue: preview.discountValue, currency: preview.currency, usageLimit: preview.usageLimit, endsAt: preview.endsAt, startsAt: preview.startsAt, domain: preview.domain, conversationId: scope.conversationId };
  const initial: Metadata = { outcome: "PENDING", requestHash, snapshot };
  let row;
  try { row = await prisma.integrationObjectLink.create({ data: { tenantId: scope.tenantId, integrationId: input.integrationId, objectType,
    localId: input.requestId, remoteId: `pending:${input.requestId}`, metadata: initial as unknown as Prisma.InputJsonValue } }); }
  catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    const duplicate = await prisma.integrationObjectLink.findUniqueOrThrow({ where: { integrationId_objectType_localId: { integrationId: input.integrationId, objectType, localId: input.requestId } } });
    if (duplicate.tenantId !== scope.tenantId || metadataOf(duplicate.metadata).requestHash !== requestHash) throw changed();
    return outcome(duplicate);
  }
  let submitted = false;
  try {
    const data = await query(oauth, createMutation, { input: { title: input.code, code: input.code, startsAt: snapshot.startsAt, endsAt: snapshot.endsAt,
      context: { all: "ALL" }, customerGets: { value: input.discountType === "PERCENTAGE" ? { percentage: input.discountValue / 100 }
        : { discountAmount: { amount: `${Math.floor(input.discountValue / 100)}.${String(input.discountValue % 100).padStart(2, "0")}`, appliesOnEachItem: false } }, items: { all: true } }, usageLimit: input.usageLimit, appliesOncePerCustomer: true } }, async () => {
      await currentConnection(scope, input.integrationId, oauth);
      submitted = true;
    });
    const created = data.discountCodeBasicCreate as { codeDiscountNode?: { id?: string }; userErrors?: Array<{ message?: string }> };
    if (created?.userErrors?.length) {
      return outcome(await prisma.integrationObjectLink.update({ where: { id: row.id }, data: { metadata: { ...initial, outcome: "REJECTED", error: "Shopify rejected the discount. Check the code and terms in your store before preparing another offer." } as unknown as Prisma.InputJsonValue } }));
    }
    if (!created?.codeDiscountNode?.id?.startsWith("gid://shopify/DiscountCodeNode/")) throw new Error("Missing acknowledgement");
    return outcome(await prisma.integrationObjectLink.update({ where: { id: row.id }, data: { remoteId: created.codeDiscountNode.id,
      metadata: { ...initial, outcome: "CONFIRMED" } as unknown as Prisma.InputJsonValue } }));
  } catch (error) {
    return outcome(await prisma.integrationObjectLink.update({ where: { id: row.id }, data: { metadata: { ...initial,
      outcome: submitted ? "UNKNOWN" : "REJECTED", error: submitted ? "Shopify did not confirm creation. Check this offer before preparing another discount; it will not be retried automatically." : error instanceof Error ? error.message : "Creation stopped before contacting Shopify." } as unknown as Prisma.InputJsonValue } }));
  }
}

export async function checkInboxShopifyOffer(scope: InboxCommerceScope, offerId: string) {
  await manager(scope);
  const row = await prisma.integrationObjectLink.findFirst({ where: { id: offerId, tenantId: scope.tenantId, objectType } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Offer not found.");
  const metadata = metadataOf(row.metadata);
  const { oauth } = await connection(scope, row.integrationId);
  if (oauth.domain !== metadata.snapshot.domain || !(await discountAccess(oauth)).authorized) throw changed();
  const data = await query(oauth, verifyQuery, { code: metadata.snapshot.code });
  const remoteId = verifiedDiscount(data.codeDiscountNodeByCode, metadata.snapshot, true);
  await currentConnection(scope, row.integrationId, oauth);
  return outcome(await prisma.integrationObjectLink.update({ where: { id: row.id }, data: { remoteId, metadata: { ...metadata, outcome: "CONFIRMED", error: null } as unknown as Prisma.InputJsonValue } }));
}

export async function shareInboxShopifyOffer(scope: InboxCommerceScope, offerId: string, requestId: string) {
  await manager(scope);
  const shareType = `inbox_shopify_offer_share:${scope.conversationId}`;
  const offer = await prisma.integrationObjectLink.findFirst({ where: { id: offerId, tenantId: scope.tenantId, objectType } });
  if (!offer) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Offer not found.");
  const existing = await prisma.integrationObjectLink.findUnique({ where: { integrationId_objectType_localId: { integrationId: offer.integrationId, objectType: shareType, localId: requestId } } });
  if (existing) {
    if (existing.tenantId !== scope.tenantId || existing.contentHash !== offerId) throw changed();
    return { outcome: metadataOf(existing.metadata).outcome, messageId: metadataOf(existing.metadata).messageId ?? null };
  }
  const { oauth } = await connection(scope, offer.integrationId);
  const verified = await checkInboxShopifyOffer(scope, offerId);
  const conversation = await conversationFor(scope);
  await checkConversationReplyEligibility(scope.tenantId, conversation);
  const saving = verified.discountType === "PERCENTAGE" ? `${verified.discountValue}%` : new Intl.NumberFormat("en", { style: "currency", currency: verified.currency }).format(verified.discountValue / 100);
  const content = `${saving} off all products with code ${verified.code}.\nShop: https://${verified.domain}/discount/${encodeURIComponent(verified.code)}\nValid until ${new Date(verified.endsAt).toISOString()}. One use per customer; ${verified.usageLimit} uses in total. Store terms apply.`;
  let command;
  try { command = await prisma.integrationObjectLink.create({ data: { tenantId: scope.tenantId, integrationId: offer.integrationId, objectType: shareType,
    localId: requestId, remoteId: `pending:${requestId}`, contentHash: offerId, metadata: { outcome: "PENDING" } } }); }
  catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    return { outcome: "UNKNOWN", messageId: null };
  }
  let submitted = false;
  try {
    await currentConnection(scope, offer.integrationId, oauth);
    if (oauth.domain !== verified.domain) throw changed();
    const { message } = await sendConversationReply({ tenantId: scope.tenantId, conversationId: scope.conversationId,
      body: content, actorUserId: scope.actorUserId, isHumanInboxReply: true, beforeWhatsAppSend: async () => {
        await currentConnection(scope, offer.integrationId, oauth);
        submitted = true;
      } });
    const now = new Date();
    await prisma.conversation.update({ where: { id: scope.conversationId }, data: { lastMessageAt: now, lastOutboundAt: now, slaBreachedAt: null } });
    await prisma.integrationObjectLink.update({ where: { id: command.id }, data: { remoteId: message.id, metadata: { outcome: "CONFIRMED", messageId: message.id } } });
    return { outcome: "CONFIRMED", messageId: message.id };
  } catch (error) {
    const result = submitted ? "UNKNOWN" : "REJECTED";
    await prisma.integrationObjectLink.update({ where: { id: command.id }, data: { metadata: { outcome: result,
      ...(submitted ? {} : { error: error instanceof Error ? error.message : "Offer sharing stopped before contacting WhatsApp." }) } } });
    return { outcome: result, messageId: null };
  }
}
