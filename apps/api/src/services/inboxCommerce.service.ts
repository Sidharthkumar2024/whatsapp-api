import { createHash } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, type UserRole } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { assertWhatsAppReplyWindow } from "../lib/whatsappReplyWindow";
import { conversationAssignmentScope, type ChatAccess } from "./conversationAccess";
import { getReplySender } from "./conversationSend.service";
import { assertChannelAvailable } from "./channelAvailability.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { assertCanSend, recordSend } from "./sendThrottle.service";
import { ComplianceScope, enforceCompliance } from "./compliance.service";
import { getWhatsAppProvider } from "./whatsapp.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";

export interface InboxCommerceScope { tenantId: string; conversationId: string; actorUserId: string }
export interface InboxCommerceSend {
  requestId: string; catalogId: string; productId: string; productIds?: string[]; kind: "CATALOG" | "PRODUCT" | "COLLECTION"; body: string; footer?: string;
}
export interface InboxCommerceProduct {
  id: string; retailerId: string; title: string; description: string | null;
  priceLabel: string | null; imageUrl: string | null; available: boolean; inStock: boolean;
}
type MetaProduct = { id?: unknown; retailer_id?: unknown; name?: unknown; description?: unknown; price?: unknown;
  image_url?: unknown; availability?: unknown; visibility?: unknown; product_catalog?: { id?: unknown } };
const unavailable = () => new ApiError(ErrorCodes.BAD_REQUEST, 502, "Meta could not verify this number's catalog. Check its catalog connection and permissions, then reload.");
const changed = () => new ApiError(ErrorCodes.CONFLICT, 409, "The conversation, number or catalog changed. Reload the catalog before sending.");
const fields = "id,retailer_id,name,description,price,image_url,availability,visibility";
const numericId = (value: unknown): value is string => typeof value === "string" && /^\d{1,32}$/.test(value);

function safeImage(value: unknown): string | null {
  try { const url = new URL(typeof value === "string" ? value : ""); return url.protocol === "https:" && !url.username && !url.password ? url.href : null; } catch { return null; }
}
function productView(value: MetaProduct): InboxCommerceProduct | null {
  if (!numericId(value.id) || typeof value.retailer_id !== "string" || !value.retailer_id.trim() || value.retailer_id.length > 100 ||
      typeof value.name !== "string" || !value.name.trim()) return null;
  const availability = typeof value.availability === "string" ? value.availability.toLowerCase().replace(/_/g, " ") : "";
  return {
    id: value.id, retailerId: value.retailer_id, title: value.name.slice(0, 200),
    description: typeof value.description === "string" ? value.description.slice(0, 2000) : null,
    // Use the provider's formatted price; never turn an absent/unparseable price into a free product.
    priceLabel: typeof value.price === "string" && value.price.trim() ? value.price.slice(0, 80) : null,
    imageUrl: safeImage(value.image_url),
    inStock: availability === "in stock",
    available: ["in stock", "preorder", "available for order"].includes(availability) && (value.visibility === undefined || value.visibility === "published"),
  };
}

async function graph(path: string, accessToken: string, params: Record<string, string>) {
  const response = await fetch(`${META_GRAPH_BASE}/${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${accessToken}` }, redirect: "error", signal: AbortSignal.timeout(10_000),
  }).catch(() => { throw unavailable(); });
  const body = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !body || body.error) throw unavailable();
  return body;
}

/** Re-read actor/tenant/custom-role state rather than granting stale cached permissions during a provider roundtrip. */
export async function conversationFor(scope: InboxCommerceScope) {
  const actor = await prisma.user.findFirst({
    where: { id: scope.actorUserId, tenantId: scope.tenantId, status: "ACTIVE", tenant: { status: "ACTIVE" } },
    select: { role: true, assignedTeamId: true, customRole: { select: { tenantId: true, permissions: true, chatScope: true, numberIds: true } } },
  });
  const permissions = [Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY];
  if (!actor || permissions.some(permission => !RolePermissions[actor.role as UserRole]?.includes(permission) ||
    actor.customRole && (actor.customRole.tenantId !== scope.tenantId || !actor.customRole.permissions.includes(permission)))) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Current conversation read and reply permissions are required.");
  }
  const access: ChatAccess | null = actor.customRole ? {
    chatScope: actor.customRole.chatScope === "team" ? "team" : actor.customRole.chatScope === "assigned" ? "assigned" : "all",
    teamId: actor.assignedTeamId, numberIds: actor.customRole.numberIds,
  } : null;
  const conversation = await prisma.conversation.findFirst({
    where: { id: scope.conversationId, tenantId: scope.tenantId, contact: { tenantId: scope.tenantId },
      ...conversationAssignmentScope(actor.role, scope.actorUserId, access) },
    include: { contact: { select: { id: true, phoneNumber: true, optedOut: true } },
      wabaNumber: { select: { tenantId: true, wabaId: true, isPrimary: true, status: true } },
      tenant: { select: { status: true, wabaId: true, parentTenant: { select: { status: true } } } } },
  });
  if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  if (conversation.tenant.status !== "ACTIVE" || conversation.tenant.parentTenant && conversation.tenant.parentTenant.status !== "ACTIVE") {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The workspace or partner account is unavailable for sending.");
  }
  if (conversation.channel !== "WHATSAPP") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Catalog messages are available only in WhatsApp conversations.");
  await assertChannelAvailable("WHATSAPP", scope.tenantId);
  return conversation;
}

async function senderFor(scope: InboxCommerceScope, conversation: Awaited<ReturnType<typeof conversationFor>>) {
  const number = conversation.wabaNumber;
  if (number && (number.tenantId !== scope.tenantId || number.status !== "ACTIVE")) throw changed();
  const wabaId = number?.wabaId ?? (!conversation.wabaNumberId || number?.isPrimary ? conversation.tenant.wabaId : null);
  if (!numericId(wabaId)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect this conversation's WhatsApp number before using its catalog.");
  const config = await getReplySender(scope.tenantId, conversation.wabaNumberId);
  const billing = await resolveWhatsAppMessageBilling(scope.tenantId, config);
  const provider = await getWhatsAppProvider({ tenantId: scope.tenantId, phoneNumberId: config.phoneNumberId, ...billing });
  if (provider.key !== "meta") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This catalog picker requires a Meta Cloud API connection for the selected number.");
  return { config, billing, provider, wabaId };
}

async function connectedCatalogs(scope: InboxCommerceScope, sender: Awaited<ReturnType<typeof senderFor>>) {
  const result = await graph(`${sender.wabaId}/product_catalogs`, sender.config.accessToken, { fields: "id", limit: "20" });
  if (!Array.isArray(result.data) || result.data.some(row => !row || typeof row !== "object" || !numericId((row as { id?: unknown }).id))) throw unavailable();
  const ids = result.data.map(row => (row as { id: string }).id);
  return prisma.commerceCatalog.findMany({ where: { tenantId: scope.tenantId, status: "CONNECTED", metaCatalogId: { in: ids } },
    select: { id: true, name: true, metaCatalogId: true }, orderBy: { name: "asc" }, take: 20 });
}

export async function listInboxCommerce(scope: InboxCommerceScope, input: { catalogId?: string; after?: string } = {}) {
  const conversation = await conversationFor(scope);
  const sender = await senderFor(scope, conversation);
  const catalogs = await connectedCatalogs(scope, sender);
  const catalog = input.catalogId ? catalogs.find(row => row.id === input.catalogId) : catalogs[0];
  if (input.catalogId && !catalog) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This catalog is not connected to the conversation's number.");
  let products: InboxCommerceProduct[] = [];
  let nextCursor: string | null = null;
  if (catalog?.metaCatalogId) {
    const result = await graph(`${catalog.metaCatalogId}/products`, sender.config.accessToken, { fields, limit: "30", ...(input.after ? { after: input.after } : {}) });
    if (!Array.isArray(result.data) || result.data.length > 100) throw unavailable();
    products = result.data.map(row => productView((row ?? {}) as MetaProduct)).filter((row): row is InboxCommerceProduct => row !== null);
    const paging = result.paging as { next?: unknown; cursors?: { after?: unknown } } | undefined;
    if (paging?.next && typeof paging.cursors?.after === "string" && paging.cursors.after.length <= 2048) nextCursor = paging.cursors.after;
  }
  const current = await conversationFor(scope);
  const currentSender = await senderFor(scope, current);
  if (current.wabaNumberId !== conversation.wabaNumberId || currentSender.wabaId !== sender.wabaId ||
      currentSender.config.phoneNumberId !== sender.config.phoneNumberId || currentSender.config.accessToken !== sender.config.accessToken) throw changed();
  return { catalogs: catalogs.map(row => ({ id: row.id, name: row.name })), catalogId: catalog?.id ?? null,
    products, nextCursor, phoneNumberId: sender.config.phoneNumberId,
    unavailableReason: catalogs.length ? null : "No saved Meta catalog is connected to this conversation's WhatsApp account. Connect it in Commerce and reload." };
}

function commandId(scope: InboxCommerceScope, requestId: string) {
  return `inbox-commerce-${createHash("sha256").update(JSON.stringify([scope.tenantId, scope.conversationId, requestId])).digest("hex")}`;
}
type CommandPayload = { requestId: string; requestHash: string; kind: string; outcome: string };
function resultFor(message: { id: string; status: string; nativePayload: unknown; failureReason: string | null }) {
  const payload = message.nativePayload as CommandPayload;
  return { messageId: message.id, outcome: payload.outcome === "CONFIRMED" ? "CONFIRMED" : payload.outcome === "REJECTED" ? "REJECTED" : "UNCONFIRMED", error: message.failureReason };
}
async function recorded(scope: InboxCommerceScope, requestId: string, requestHash?: string) {
  const message = await prisma.message.findFirst({ where: { id: commandId(scope, requestId), conversationId: scope.conversationId,
    conversation: { tenantId: scope.tenantId }, direction: "OUTBOUND" }, select: { id: true, status: true, nativePayload: true, failureReason: true } });
  if (!message) return null;
  const payload = message.nativePayload as CommandPayload | null;
  if (!payload || payload.requestId !== requestId || requestHash && payload.requestHash !== requestHash) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This send reference was already used for a different message.");
  }
  return resultFor(message);
}

export async function getInboxCommerceSend(scope: InboxCommerceScope, requestId: string) {
  await conversationFor(scope);
  const result = await recorded(scope, requestId);
  if (!result) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "No catalog send is recorded for this reference. Reload the conversation before starting another send.");
  return result;
}

/** Persist one command before the single provider attempt. A timeout or crash never authorizes an automatic resend. */
export async function sendInboxCommerce(scope: InboxCommerceScope, input: InboxCommerceSend) {
  const conversation = await conversationFor(scope);
  const requestHash = createHash("sha256").update(JSON.stringify([input.kind, input.catalogId, input.productId, input.productIds ?? [], input.body, input.footer ?? ""])).digest("hex");
  const previous = await recorded(scope, input.requestId, requestHash);
  if (previous) return previous;
  if (conversation.contact.optedOut) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Contact has opted out; cannot send a catalog.");
  assertWhatsAppReplyWindow(conversation.lastInboundAt);
  const sender = await senderFor(scope, conversation);
  const catalogs = await connectedCatalogs(scope, sender);
  const catalog = catalogs.find(row => row.id === input.catalogId);
  if (!catalog?.metaCatalogId) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This catalog is not connected to the conversation's number.");
  const ids = input.kind === "COLLECTION" ? input.productIds ?? [] : [input.productId];
  if (!ids.length || ids.length > 30 || new Set(ids).size !== ids.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose one to 30 distinct products for a collection.");
  const products = await Promise.all(ids.map(async id => {
    const raw = await graph(id, sender.config.accessToken, { fields: `${fields},product_catalog{id}` }) as MetaProduct;
    const product = productView(raw);
    return product && product.id === id && raw.product_catalog?.id === catalog.metaCatalogId && product.available ? product : null;
  }));
  const product = products[0];
  if (!product || products.some(row => !row)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This product is unavailable in the connected Meta catalog. Reload the products.");
  }
  if (input.kind === "PRODUCT" && !sender.provider.sendProduct) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This provider cannot send a native product.");
  const content = `${input.kind === "CATALOG" ? `Catalog · ${catalog.name}` : input.kind === "COLLECTION" ? `Products · ${products.map(row => row!.title).join(", ")}` : `Product · ${product.title}`}\n${input.body}${input.footer ? `\n${input.footer}` : ""}`;
  await enforceCompliance({ tenantId: scope.tenantId, userId: scope.actorUserId, scope: ComplianceScope.REPLY,
    refId: scope.conversationId, content, heuristicsOnly: true });
  await assertCanAffordMessage(scope.tenantId, sender.billing);
  await assertCanSend(scope.tenantId, { phoneNumberId: sender.config.phoneNumberId });
  const id = commandId(scope, input.requestId);
  const payload = { requestId: input.requestId, requestHash, kind: input.kind, catalogId: catalog.id,
    metaCatalogId: catalog.metaCatalogId, productId: product.id, retailerId: product.retailerId, title: product.title,
    products: products.map(row => ({ id: row!.id, retailerId: row!.retailerId, title: row!.title })), actorUserId: scope.actorUserId, outcome: "PENDING" };
  try {
    await prisma.message.create({ data: { id, conversationId: scope.conversationId, direction: "OUTBOUND", status: "PENDING", content,
      nativePayload: payload, inboxHumanReply: true } });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error;
    const existing = await recorded(scope, input.requestId, requestHash);
    if (!existing) throw error;
    return existing;
  }
  let submitted = false;
  let metaMessageId: string;
  try {
    const current = await conversationFor(scope);
    const currentSender = await senderFor(scope, current);
    const currentCatalog = await prisma.commerceCatalog.findFirst({ where: { id: catalog.id, tenantId: scope.tenantId, status: "CONNECTED", metaCatalogId: catalog.metaCatalogId }, select: { id: true } });
    if (!currentCatalog || current.contact.optedOut || current.wabaNumberId !== conversation.wabaNumberId || current.contact.phoneNumber !== conversation.contact.phoneNumber ||
        currentSender.config.phoneNumberId !== sender.config.phoneNumberId || currentSender.config.accessToken !== sender.config.accessToken || currentSender.wabaId !== sender.wabaId) throw changed();
    assertWhatsAppReplyWindow(current.lastInboundAt);
    await assertChannelAvailable("WHATSAPP", scope.tenantId);
    submitted = true;
    const args = { ...sender.config, to: current.contact.phoneNumber.replace(/^\+/, ""), body: input.body, ...(input.footer ? { footer: input.footer } : {}) };
    // Use this resolved adapter once; catalog content cannot fail over to another account or transport.
    const result = input.kind === "CATALOG"
      ? await sender.provider.sendCatalog({ ...args, thumbnailProductId: product.retailerId })
      : input.kind === "COLLECTION" ? await sender.provider.sendMpm({ ...args, catalogId: catalog.metaCatalogId, headerText: "Products for you", sections: [{ title: "Selected products", productRetailerIds: products.map(row => row!.retailerId) }] })
      : sender.provider.sendProduct ? await sender.provider.sendProduct({ ...args, catalogId: catalog.metaCatalogId, productRetailerId: product.retailerId })
      : (() => { throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The selected provider cannot send a single product."); })();
    metaMessageId = result.providerMessageId;
    if (!metaMessageId) throw new Error("Provider acknowledgement missing");
  } catch (error) {
    const failureReason = submitted ? "Meta did not confirm this catalog send. Check the conversation before starting another send." : error instanceof ApiError ? error.message : "The catalog send was stopped before contacting Meta. Reload before trying again.";
    const message = await prisma.message.update({ where: { id }, data: { status: submitted ? "PENDING" : "FAILED", failureReason,
      nativePayload: { ...payload, outcome: submitted ? "UNKNOWN" : "REJECTED" } }, select: { id: true, status: true, nativePayload: true, failureReason: true } });
    return resultFor(message);
  }
  const message = await prisma.message.update({ where: { id }, data: { status: "SENT", metaMessageId, failureReason: null,
    nativePayload: { ...payload, outcome: "CONFIRMED" } }, select: { id: true, status: true, nativePayload: true, failureReason: true } });
  const now = new Date();
  await prisma.conversation.update({ where: { id: scope.conversationId }, data: { lastMessageAt: now, lastOutboundAt: now, slaBreachedAt: null } });
  await recordSend(scope.tenantId, { phoneNumberId: sender.config.phoneNumberId });
  await debitMessage(scope.tenantId, metaMessageId, { ...sender.billing, actorUserId: scope.actorUserId, reason: `Inbox ${input.kind.toLowerCase()} ${scope.conversationId}` });
  return resultFor(message);
}
