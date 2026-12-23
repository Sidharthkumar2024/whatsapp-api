// ============================================================================
// Help Center — tenant-scoped article management (Omnibox Help Center).
// Gated by KNOWLEDGE_BASE_MANAGE (content-management capability). Public
// reader endpoints are out of scope for this slice.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  archiveArticle,
  createArticle,
  deleteArticle,
  getArticle,
  listArticles,
  publishArticle,
  updateArticle,
} from "../services/helpCenter.service";
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from "../services/helpCategory.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.KNOWLEDGE_BASE_MANAGE));

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  locale: z.string().trim().min(2).max(10).optional(),
  search: z.string().trim().min(1).max(200).optional(),
});

const createSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().min(1).max(100_000),
  category: z.string().trim().min(1).max(80).optional(),
  locale: z.string().trim().min(2).max(10).optional(),
  slug: z.string().trim().min(1).max(80).optional(),
  authorName: z.string().trim().max(120).optional(),
  publish: z.boolean().optional(),
});

const updateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().min(1).max(100_000).optional(),
  category: z.string().trim().min(1).max(80).optional(),
  slug: z.string().trim().min(1).max(80).optional(),
  authorName: z.string().trim().max(120).nullable().optional(),
});

router.get("/articles", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const q = listQuerySchema.parse(req.query);
    res.json({ success: true, data: await listArticles(req.tenantId!, q) });
  } catch (err) {
    next(err);
  }
});

const categoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(280).optional(),
  locale: z.string().trim().min(2).max(10).optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
});

const categoryUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(280).nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
});

router.get("/categories", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listCategories(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.post("/categories", auditAfter("CREATE", "HelpCenterCategory"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = categoryCreateSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createCategory(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.patch("/categories/:id", auditAfter("UPDATE", "HelpCenterCategory"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = categoryUpdateSchema.parse(req.body);
    res.json({ success: true, data: await updateCategory(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.delete(
  "/categories/:id", auditAfter("DELETE", "HelpCenterCategory"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await deleteCategory(req.tenantId!, req.params.id);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/articles/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getArticle(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/articles", auditAfter("CREATE", "HelpCenterArticle"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.parse(req.body);
    res.status(201).json({ success: true, data: await createArticle(req.tenantId!, body) });
  } catch (err) {
    next(err);
  }
});

router.patch("/articles/:id", auditAfter("UPDATE", "HelpCenterArticle"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    res.json({ success: true, data: await updateArticle(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/articles/:id/publish", auditAfter("UPDATE", "HelpCenterArticle"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await publishArticle(req.tenantId!, req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/articles/:id/archive", auditAfter("UPDATE", "HelpCenterArticle"),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await archiveArticle(req.tenantId!, req.params.id) });
    } catch (err) {
      next(err);
    }
  },
);

router.delete("/articles/:id", auditAfter("DELETE", "HelpCenterArticle"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteArticle(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
