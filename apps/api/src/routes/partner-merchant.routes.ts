import { Router } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission, requireRole, requirePartnerCapability, PartnerCapabilities } from "../middleware/rbac";
import { listMerchantGateways, saveMerchantGateway, loadMerchantCredentials, disableMerchantGateway, partnerMerchantTaxPatch, updatePartnerMerchantTax } from "../services/partnerMerchantGateway.service";
import { beginPartnerRetailCheckout, checkPartnerRetailCheckout, getPartnerRetailCheckoutCatalog, partnerRetailCheckoutEnabled, reconcilePartnerMerchantWebhook } from "../services/partnerRetailCheckout.service";
import { verifySwiftMerchantWebhook } from "../services/partnerMerchantClient";

function rejectSupportSession(req: RequestWithAuth, _res: unknown, next: (error?: unknown) => void) {
  next(req.impersonating ? new ApiError(ErrorCodes.FORBIDDEN, 403, "Use your own account to manage payments.") : undefined);
}

export const partnerMerchantRouter = Router();
partnerMerchantRouter.use(requireAuth, requireTenantScope, requireRole(UserRole.WHITE_LABEL_ADMIN), requirePartnerCapability(PartnerCapabilities.FINANCE_MANAGE), rejectSupportSession);
partnerMerchantRouter.get("/", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await listMerchantGateways(req.tenantId!) }); } catch (error) { next(error); }
});
partnerMerchantRouter.get("/setup", async (req: RequestWithAuth, res, next) => {
  try {
    const partnerTenantId = req.tenantId!;
    const gateways = await listMerchantGateways(partnerTenantId);
    const publishedAnnualPrices = await prisma.partnerRetailPrice.count({
      where: {
        partnerTenantId,
        isActive: true,
        currency: "INR",
        priceInPaisa: { gt: 0 },
        plan: { billingCycle: { in: ["annual", "yearly"], mode: "insensitive" } },
      },
    });
    res.json({
      success: true,
      data: {
        gateways,
        onlineCheckoutEnabled: partnerRetailCheckoutEnabled(),
        requiresLiveGateway: process.env.NODE_ENV === "production",
        publishedAnnualPrices,
      },
    });
  } catch (error) { next(error); }
});
partnerMerchantRouter.put("/", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await saveMerchantGateway(req.tenantId!, req.userId!, req.body) }); } catch (error) { next(error); }
});
partnerMerchantRouter.patch("/:id/tax", async (req: RequestWithAuth, res, next) => {
  try {
    const id = z.string().cuid().parse(req.params.id);
    const { taxBps } = partnerMerchantTaxPatch.parse(req.body);
    res.json({ success: true, data: await updatePartnerMerchantTax(req.tenantId!, req.userId!, id, taxBps) });
  } catch (error) { next(error); }
});
partnerMerchantRouter.post("/:id/disable", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await disableMerchantGateway(req.tenantId!, req.userId!, z.string().cuid().parse(req.params.id)) }); } catch (error) { next(error); }
});

export const partnerRetailCheckoutRouter = Router();
partnerRetailCheckoutRouter.use(requireAuth, requireTenantScope, requireRole(UserRole.BUSINESS_ADMIN), requirePermission(Permissions.BILLING_VIEW), rejectSupportSession);
partnerRetailCheckoutRouter.get("/", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await getPartnerRetailCheckoutCatalog(req.tenantId!) }); } catch (error) { next(error); }
});
const checkoutInput = z.object({ planId: z.string().cuid(), credentialId: z.string().cuid(), expectedAmountInPaisa: z.number().int().positive().max(2_147_483_647), idempotencyKey: z.string().uuid() }).strict();
partnerRetailCheckoutRouter.post("/", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await beginPartnerRetailCheckout({ ...checkoutInput.parse(req.body), tenantId: req.tenantId!, userId: req.userId! }) }); } catch (error) { next(error); }
});
partnerRetailCheckoutRouter.post("/:id/check-status", async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await checkPartnerRetailCheckout(req.tenantId!, z.string().cuid().parse(req.params.id)) }); } catch (error) { next(error); }
});

function hmacMatches(raw: Buffer, secret: string, signature: string) {
  return /^[a-f0-9]{64}$/i.test(signature) && timingSafeEqual(createHmac("sha256", secret).update(raw).digest(), Buffer.from(signature, "hex"));
}

export const merchantPaymentWebhookRouter = Router();
merchantPaymentWebhookRouter.post("/:credentialId", async (req, res, next) => {
  try {
    const credentialId = z.string().cuid().parse(req.params.credentialId);
    const credential = await prisma.secretVaultEntry.findFirst({ where: { id: credentialId, scope: "PARTNER", label: { startsWith: "Partner merchant checkout: " } }, select: { tenantId: true } });
    if (!credential?.tenantId) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Payment receiver not found.");
    const { value } = await loadMerchantCredentials(credential.tenantId, credentialId);
    const raw = (req as typeof req & { rawBody?: Buffer }).rawBody;
    if (!raw?.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A signed payment callback is required.");
    let valid = false;
    if (value.gateway === "SWIFTUPI") valid = verifySwiftMerchantWebhook(raw, value.webhookSecret, req.get("X-Gateway-Timestamp") ?? "", req.get("X-Gateway-Signature") ?? "");
    if (value.gateway === "RAZORPAY") valid = hmacMatches(raw, value.webhookSecret, req.get("X-Razorpay-Signature") ?? "");
    if (value.gateway === "STRIPE") {
      const parts = (req.get("Stripe-Signature") ?? "").split(",");
      const timestamp = parts.find(part => part.startsWith("t="))?.slice(2) ?? "";
      valid = /^\d{10}$/.test(timestamp) && Math.abs(Date.now() / 1000 - Number(timestamp)) <= 300 && parts.filter(part => part.startsWith("v1=")).some(part => hmacMatches(Buffer.concat([Buffer.from(`${timestamp}.`), raw]), value.webhookSecret, part.slice(3)));
    }
    if (!valid) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Payment signature is invalid.");
    const body = z.object({ event: z.string().optional(), type: z.string().optional(), data: z.unknown().optional(), payload: z.unknown().optional() }).parse(req.body);
    const swift = z.object({ order_id: z.string() }).safeParse(body.data);
    const stripe = z.object({ object: z.object({ id: z.string() }) }).safeParse(body.data);
    const razorpay = z.object({ payment_link: z.object({ entity: z.object({ id: z.string() }) }) }).safeParse(body.payload);
    const gatewayOrderId = value.gateway === "SWIFTUPI" && swift.success ? swift.data.order_id
      : value.gateway === "STRIPE" && stripe.success ? stripe.data.object.id
      : value.gateway === "RAZORPAY" && razorpay.success ? razorpay.data.payment_link.entity.id : null;
    if (gatewayOrderId) {
      // Never trust callback amount/status as proof: refetch with this exact
      // merchant's credentials and match the immutable checkout snapshot.
      await reconcilePartnerMerchantWebhook(credential.tenantId, credentialId, gatewayOrderId);
    }
    res.json({ success: true });
  } catch (error) { next(error); }
});
