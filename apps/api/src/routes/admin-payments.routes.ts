import { getPlatformSwiftUpiSettings, updatePlatformSwiftUpiSettings } from "../services/platformSwiftUpiSettings.service";
// ============================================================================
// SuperAdmin payment operations routes (Claude FINAL §4)
//
// Read-only payment + webhook log views for debugging the recharge
// pipeline. SUPER_ADMIN only — these expose every tenant's payment
// activity, so they're not partner- or customer-scoped.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { prisma } from "@nexaflow/db";
import { z } from "zod";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { PlatformCapabilities, platformRoleHasCapability, requirePlatformCapability, requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  listInvoices,
  listPaymentGatewaySettings,
  listPaymentNotificationTemplates,
  listPaymentOrders,
  listPaymentWebhookLogs,
  parseInvoiceFilters,
  parsePaymentOrderFilters,
  parsePaymentWebhookFilters,
  updatePaymentGatewaySetting,
  updatePaymentNotificationTemplate,
} from "../services/paymentOps.service";
import { getInvoiceTemplate, loadInvoicePdfBytes, renderInvoiceTemplatePreview, updateInvoiceTemplate } from "../services/invoice.service";
import { customerPlanCheckoutTaxPatch, getCustomerPlanCheckoutTax, setCustomerPlanCheckoutTax } from "../services/customerPlanCheckoutTax.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));

function excludeSupportSession(req: RequestWithAuth, _res: Response, next: NextFunction) {
  if (req.impersonating || req.actorUserId) {
    return next(new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Manage payment settings from your own account."));
  }
  next();
}

router.get("/settings/swiftupi", excludeSupportSession, async (req: RequestWithAuth, res, next) => {
  try {
    const settings = await getPlatformSwiftUpiSettings();
    const canManage = platformRoleHasCapability(req.platformRole, PlatformCapabilities.FINANCE_MUTATE);
    res.set("Cache-Control", "no-store").json({ success: true, data: { ...settings, canManage } });
  } catch (error) { next(error); }
});

router.patch("/settings/swiftupi", excludeSupportSession, requirePlatformCapability(PlatformCapabilities.FINANCE_MUTATE), async (req: RequestWithAuth, res, next) => {
  try {
    const settings = await updatePlatformSwiftUpiSettings(req.body, { userId: req.userId!, ...extractRequestMeta(req) });
    res.set("Cache-Control", "no-store").json({ success: true, data: { ...settings, canManage: true } });
  } catch (error) { next(error); }
});

function requireInvoiceReadAccess(req: RequestWithAuth, _res: Response, next: NextFunction) {
  if (!["OWNER", "FINANCE", "AUDITOR"].includes(req.platformRole ?? "OWNER")) {
    return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Invoice access requires a finance or auditor role."));
  }
  next();
}

router.get("/settings/checkout-tax", requireInvoiceReadAccess, excludeSupportSession, async (req: RequestWithAuth, res, next) => {
  try {
    const tax = await getCustomerPlanCheckoutTax();
    const canManage = platformRoleHasCapability(req.platformRole, PlatformCapabilities.FINANCE_MUTATE);
    res.set("Cache-Control", "no-store").json({ success: true, data: { ...tax, canManage } });
  } catch (error) { next(error); }
});

router.patch("/settings/checkout-tax", excludeSupportSession, requirePlatformCapability(PlatformCapabilities.FINANCE_MUTATE), async (req: RequestWithAuth, res, next) => {
  try {
    const input = customerPlanCheckoutTaxPatch.parse(req.body);
    const tax = await setCustomerPlanCheckoutTax(input, { userId: req.userId!, ...extractRequestMeta(req) });
    res.set("Cache-Control", "no-store").json({ success: true, data: { ...tax, canManage: true } });
  } catch (error) { next(error); }
});

const invoiceTemplatePatchSchema = z.object({
  issuerName: z.string().trim().min(1).max(120).refine((text) => !/[\x00-\x1f\x7f]/.test(text), "Enter a single-line issuer name.").optional(), // eslint-disable-line no-control-regex -- control characters are matched on purpose
  footerText: z.string().trim().max(400).refine((text) => !/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(text), "Remove control characters from the footer.").optional(), // eslint-disable-line no-control-regex -- control characters are matched on purpose
  issuerAddress: z.string().trim().max(300).refine((text) => !/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(text), "Remove control characters from the address.").optional(), // eslint-disable-line no-control-regex
  issuerCin: z.string().trim().toUpperCase().regex(/^([LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6})?$/, "Enter the 21-character company number (CIN), or leave it blank.").optional(),
  issuerGstin: z.string().trim().toUpperCase().regex(/^(\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d])?$/, "Enter the 15-character GSTIN, or leave it blank.").optional(),
}).strict();

router.get("/invoice-template", requireInvoiceReadAccess, async (_req, res, next) => {
  try {
    res.set("Cache-Control", "no-store").json({ success: true, data: await getInvoiceTemplate() });
  } catch (err) { next(err); }
});

router.patch("/invoice-template", requirePlatformCapability(PlatformCapabilities.FINANCE_MUTATE), async (req: RequestWithAuth, res, next) => {
  try {
    const input = invoiceTemplatePatchSchema.parse(req.body);
    const data = await updateInvoiceTemplate(input, { tenantId: req.tenantId ?? null, userId: req.userId!, ...extractRequestMeta(req) });
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (err) { next(err); }
});

router.get("/invoice-template/pdf", requireInvoiceReadAccess, async (_req, res, next) => {
  try {
    res.set("Cache-Control", "no-store").type("application/pdf").send(await renderInvoiceTemplatePreview());
  } catch (err) { next(err); }
});

const gatewayPatchSchema = z.object({
  enabled: z.boolean().optional(),
  mode: z.string().trim().min(1).max(40).optional(),
  credentialHint: z.string().trim().max(600).nullable().optional(),
  instructions: z.string().trim().max(2000).nullable().optional(),
});

const notificationPatchSchema = z.object({
  enabled: z.boolean().optional(),
  subject: z.string().trim().min(1).max(240).optional(),
  message: z.string().trim().min(1).max(4000).optional(),
});

router.get(
  "/settings",
  async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const [gateways, notifications] = await Promise.all([
        listPaymentGatewaySettings(),
        listPaymentNotificationTemplates(),
      ]);
      res.json({ success: true, data: { gateways, notifications } });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/settings/gateways/:gateway",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = gatewayPatchSchema.parse(req.body);
      const saved = await updatePaymentGatewaySetting(
        req.params.gateway,
        body,
        req.userId,
      );
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PaymentGatewaySetting",
        resourceId: saved.gateway,
        newValues: body,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/settings/notifications/:event",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = notificationPatchSchema.parse(req.body);
      const saved = await updatePaymentNotificationTemplate(
        req.params.event,
        body,
        req.userId,
      );
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "PaymentNotificationTemplate",
        resourceId: saved.event,
        newValues: body,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/invoices",
  requireInvoiceReadAccess,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const filters = parseInvoiceFilters(req.query);
      const items = await listInvoices(filters);
      res.set("Cache-Control", "no-store").json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/invoices/:id/pdf", requireInvoiceReadAccess, async (req, res, next) => {
  try {
    const invoice = await prisma.invoice.findUnique({ where: { id: req.params.id } });
    if (!invoice) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Invoice not found.");
    const bytes = await loadInvoicePdfBytes(invoice);
    res.set("Cache-Control", "private, no-store").attachment(`${invoice.invoiceNumber}.pdf`).send(bytes);
  } catch (err) { next(err); }
});

router.get(
  "/orders",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const filters = parsePaymentOrderFilters(req.query);
      const items = await listPaymentOrders(filters);
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/webhooks",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const filters = parsePaymentWebhookFilters(req.query);
      const items = await listPaymentWebhookLogs(filters);
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
