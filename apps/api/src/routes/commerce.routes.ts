// ============================================================================
// Commerce — WhatsApp catalog + products. Tenant-scoped, gated by
// COMMERCE_MANAGE. Meta catalog connect/sync + orders land in following slices.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  createCatalog,
  createProduct,
  deleteCatalog,
  deleteProduct,
  listCatalogs,
  listProducts,
  updateProduct,
} from "../services/commerce.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.COMMERCE_MANAGE));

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

router.post("/catalogs", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = catalogSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createCatalog(req.tenantId!, body.name) });
  } catch (err) {
    next(err);
  }
});

router.delete("/catalogs/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteCatalog(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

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
  "/catalogs/:id/products",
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

router.patch("/products/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = productUpdateSchema.parse(req.body);
    res.json({ success: true, data: await updateProduct(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.delete("/products/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteProduct(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
