// ============================================================================
// Commerce — WhatsApp catalog + products. Tenant-scoped, gated by
// COMMERCE_MANAGE. Meta catalog connect/sync + orders land in following slices.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { hasPermission, requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { listMetaPaymentConfigurations } from "../services/commercePaymentConfigurations.service";
import {
  connectMetaCatalog,
  createCatalog,
  createProduct,
  deleteCatalog,
  deleteProduct,
  listCatalogs,
  listProducts,
  requireMetaCatalogId,
  syncCatalogProducts,
  updateProduct,
} from "../services/commerce.service";
import { fetchMetaCatalogProducts, getMetaCommercePreferences, listLinkedMetaCatalogs, pushCatalogToMeta, updateMetaCommercePreferences } from "../services/commerceCatalogMeta.service";
import {
  createOrder,
  deleteOrder,
  getOrder,
  listOrders,
  setOrderStatus,
  notifyOrderStatus,
} from "../services/order.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.COMMERCE_MANAGE));

const commercePreferencesSchema = z.object({ catalogVisible: z.boolean(), cartEnabled: z.boolean() }).strict();

router.get("/numbers/:id/payment-configurations", async (req: RequestWithAuth, res, next) => {
  try {
    if (req.customRole?.numberIds?.length && !req.customRole.numberIds.includes(req.params.id)) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp number not found.");
    }
    const data = await listMetaPaymentConfigurations(req.tenantId!, req.params.id);
    res.set("Cache-Control", "private, no-store").json({ success: true, data });
  } catch (error) { next(error); }
});

router.get("/numbers/:id/preferences", async (req: RequestWithAuth, res, next) => {
  try {
    res.json({ success: true, data: await getMetaCommercePreferences(req.tenantId!, req.params.id) });
  } catch (error) { next(error); }
});

router.patch("/numbers/:id/preferences", async (req: RequestWithAuth, res, next) => {
  try {
    const values = commercePreferencesSchema.parse(req.body);
    const data = await updateMetaCommercePreferences(req.tenantId!, req.params.id, values);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "WhatsAppCommercePreferences", resourceId: req.params.id, newValues: data, ...extractRequestMeta(req) });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

const catalogSchema = z.object({ name: z.string().trim().min(1).max(120) });

const productSchema = z.object({
  retailerId: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  price: z.number().int().nonnegative(),
  currency: z.string().trim().length(3).optional(),
  imageUrl: z.string().trim().url().nullable().optional(),
  availability: z.enum(["IN_STOCK", "OUT_OF_STOCK", "PREORDER"]).optional(),
});
const productUpdateSchema = productSchema.partial();

router.get("/catalogs", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listCatalogs(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.post("/catalogs", auditAfter("CREATE", "CommerceCatalog"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = catalogSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createCatalog(req.tenantId!, body.name) });
  } catch (err) {
    next(err);
  }
});

router.delete("/catalogs/:id", auditAfter("DELETE", "CommerceCatalog"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteCatalog(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

const connectMetaSchema = z.object({ metaCatalogId: z.string().trim().regex(/^\d{5,30}$/, "Choose a Meta catalog.") });

router.get("/meta-catalogs", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.set("Cache-Control", "private, no-store").json({ success: true, data: await listLinkedMetaCatalogs(req.tenantId!) });
  } catch (err) { next(err); }
});

router.post("/catalogs/:id/send-to-meta", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const metaCatalogId = await requireMetaCatalogId(req.tenantId!, req.params.id);
    const data = await pushCatalogToMeta(req.tenantId!, req.params.id, metaCatalogId);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "MetaCatalogProducts", resourceId: req.params.id,
      newValues: { metaCatalogId, sent: data.sent, missingPhoto: data.missingPhoto, rejected: data.rejected.length }, ...extractRequestMeta(req) });
    res.json({ success: true, data });
  } catch (err) { next(err); }
});

router.post(
  "/catalogs/:id/connect-meta", auditAfter("UPDATE", "CommerceCatalog"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = connectMetaSchema.parse(req.body);
      res.json({
        success: true,
        data: await connectMetaCatalog(req.tenantId!, req.params.id, body.metaCatalogId),
      });
    } catch (err) {
      next(err);
    }
  },
);

// Import products from the linked Meta catalog (creds-gated: needs a Meta connection).
router.post(
  "/catalogs/:id/sync", auditAfter("UPDATE", "CommerceCatalog"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const metaCatalogId = await requireMetaCatalogId(req.tenantId!, req.params.id);
      const result = await syncCatalogProducts(req.tenantId!, req.params.id, () =>
        fetchMetaCatalogProducts(req.tenantId!, metaCatalogId),
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/catalogs/:id/products",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await listProducts(req.tenantId!, req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/catalogs/:id/products", auditAfter("CREATE", "CatalogProduct"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = productSchema.parse(req.body);
      res
        .status(201)
        .json({ success: true, data: await createProduct(req.tenantId!, req.params.id, body) });
    } catch (err) {
      next(err);
    }
  },
);

router.patch("/products/:id", auditAfter("UPDATE", "CatalogProduct"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = productUpdateSchema.parse(req.body);
    res.json({ success: true, data: await updateProduct(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.delete("/products/:id", auditAfter("DELETE", "CatalogProduct"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteProduct(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// ---- Orders ----------------------------------------------------------------

const orderItemSchema = z.object({
  productId: z.string().cuid().nullable().optional(),
  title: z.string().trim().min(1).max(200),
  unitPrice: z.number().int().nonnegative(),
  quantity: z.number().int().min(1).max(999),
});
const createOrderSchema = z.object({
  contactId: z.string().cuid().nullable().optional(),
  currency: z.string().trim().length(3).optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  items: z.array(orderItemSchema).min(1).max(100),
});
const orderStatusSchema = z.object({
  status: z.enum(["PLACED", "CONFIRMED", "PAID", "PACKED", "SHIPPED", "DELIVERED", "CANCELLED"]),
  notifyCustomer: z.boolean().optional(),
  message: z.string().trim().min(1).max(1000).optional(),
  paymentRef: z.string().trim().max(200).nullable().optional(),
});

router.get("/orders", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    // Customer names follow the contact permission, not the commerce one.
    const trimmed = req.customRole?.permissions;
    const canReadContacts = hasPermission(req.userRole!, Permissions.CONTACT_READ)
      && (trimmed === undefined || trimmed.includes(Permissions.CONTACT_READ));
    res.json({ success: true, data: await listOrders(req.tenantId!, canReadContacts) });
  } catch (err) {
    next(err);
  }
});

router.post("/orders", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createOrderSchema.parse(req.body);
    const order = await createOrder(req.tenantId!, body);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "CREATE",
      resource: "Order",
      resourceId: order.id,
      newValues: { contactId: order.contactId, status: order.status, totalMinor: order.total, currency: order.currency },
      ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: order });
  } catch (err) {
    next(err);
  }
});

router.get("/orders/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getOrder(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.patch("/orders/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = orderStatusSchema.parse(req.body);
    const order = await setOrderStatus(req.tenantId!, req.params.id, body.status, body.paymentRef);
    const notification = body.notifyCustomer
      ? await notifyOrderStatus({ tenantId: req.tenantId!, orderId: order.id, actorUserId: req.userId, message: body.message })
      : undefined;
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "Order",
      resourceId: order.id,
      newValues: { status: order.status, customerNotified: notification?.sent ?? false },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { ...order, notification } });
  } catch (err) {
    next(err);
  }
});

router.delete("/orders/:id", auditAfter("DELETE", "Order"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteOrder(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
