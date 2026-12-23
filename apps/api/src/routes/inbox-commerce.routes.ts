import { Router } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { getInboxCommerceSend, listInboxCommerce, sendInboxCommerce } from "../services/inboxCommerce.service";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { emitToConversation } from "../lib/realtime";
import { listInboxShopifyOffers, previewInboxShopifyOffer, createInboxShopifyOffer, checkInboxShopifyOffer, shareInboxShopifyOffer } from "../services/inboxShopifyOffers.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY));
const id = z.string().trim().min(1).max(80);
const requestId = z.string().uuid();
const query = z.object({ catalogId: z.string().cuid().optional(), after: z.string().min(1).max(2048).optional() }).strict();
const send = z.object({ requestId, catalogId: z.string().cuid(), productId: z.string().regex(/^\d{1,32}$/),
  kind: z.enum(["CATALOG", "PRODUCT", "COLLECTION"]), productIds: z.array(z.string().regex(/^\d{1,32}$/)).min(1).max(30).optional(),
  body: z.string().trim().min(1).max(1024), footer: z.string().trim().max(60).optional() }).strict();
const scope = (req: RequestWithAuth) => ({ tenantId: req.tenantId!, actorUserId: req.userId!, conversationId: id.parse(req.params.id) });
const offer = z.object({ requestId, integrationId: z.string().cuid(), code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9_-]{3,29}$/),
  discountType: z.enum(["PERCENTAGE", "FIXED_AMOUNT"]), discountValue: z.number().int().min(1).max(100_000_000), usageLimit: z.number().int().min(1).max(100), endsAt: z.string().datetime() }).strict();

router.get("/:id/commerce/offers", async (req: RequestWithAuth, res, next) => {
  try { const input = z.object({ integrationId: z.string().cuid().optional() }).strict().parse(req.query);
    res.set("Cache-Control", "private, no-store").json({ success: true, data: await listInboxShopifyOffers(scope(req), input.integrationId) }); }
  catch (error) { next(error); }
});
router.post("/:id/commerce/offers/preview", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await previewInboxShopifyOffer(scope(req), offer.parse(req.body)) }); }
  catch (error) { next(error); }
});
router.post("/:id/commerce/offers", async (req: RequestWithAuth, res, next) => {
  try { const { confirmed: _confirmed, ...input } = offer.extend({ confirmed: z.literal(true), confirmationToken: z.string().min(20).max(4096) }).parse(req.body);
    const result = await createInboxShopifyOffer(scope(req), input);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "InboxShopifyOffer", resourceId: result.offerId,
      newValues: { conversationId: req.params.id, code: result.code, discountType: result.discountType, discountValue: result.discountValue, currency: result.currency, outcome: result.outcome }, ...extractRequestMeta(req) });
    res.set("Cache-Control", "private, no-store").json({ success: true, data: result }); }
  catch (error) { next(error); }
});
router.post("/:id/commerce/offers/:offerId/check", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await checkInboxShopifyOffer(scope(req), z.string().cuid().parse(req.params.offerId)) }); }
  catch (error) { next(error); }
});
router.post("/:id/commerce/offers/:offerId/share", async (req: RequestWithAuth, res, next) => {
  try { const input = z.object({ requestId }).strict().parse(req.body);
    const result = await shareInboxShopifyOffer(scope(req), z.string().cuid().parse(req.params.offerId), input.requestId);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "InboxShopifyOfferShare", resourceId: result.messageId ?? req.params.offerId,
      newValues: { conversationId: req.params.id, offerId: req.params.offerId, requestId: input.requestId, outcome: result.outcome }, ...extractRequestMeta(req) });
    if (result.messageId) try { emitToConversation(req.tenantId!, req.params.id, "message:sent", { conversationId: req.params.id, messageId: result.messageId }); } catch { /* The share command is already durable. */ }
    res.set("Cache-Control", "private, no-store").json({ success: true, data: result }); }
  catch (error) { next(error); }
});

router.get("/:id/commerce", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await listInboxCommerce(scope(req), query.parse(req.query)) }); }
  catch (error) { next(error); }
});
router.get("/:id/commerce/sends/:requestId", async (req: RequestWithAuth, res, next) => {
  try { res.set("Cache-Control", "private, no-store").json({ success: true, data: await getInboxCommerceSend(scope(req), requestId.parse(req.params.requestId)) }); }
  catch (error) { next(error); }
});
router.post("/:id/commerce/send", async (req: RequestWithAuth, res, next) => {
  try {
    const input = send.parse(req.body);
    const context = scope(req);
    const result = await sendInboxCommerce(context, input);
    await logAudit({ tenantId: context.tenantId, userId: context.actorUserId, action: "CREATE", resource: "InboxCommerceSend",
      resourceId: result.messageId, newValues: { conversationId: context.conversationId, kind: input.kind, requestId: input.requestId, outcome: result.outcome }, ...extractRequestMeta(req) });
    try { emitToConversation(context.tenantId, context.conversationId, "message:sent", { conversationId: context.conversationId, messageId: result.messageId }); } catch { /* The durable command remains readable without realtime. */ }
    res.set("Cache-Control", "private, no-store").status(result.outcome === "UNCONFIRMED" ? 202 : 200).json({ success: true, data: result });
  } catch (error) { next(error); }
});
export default router;
