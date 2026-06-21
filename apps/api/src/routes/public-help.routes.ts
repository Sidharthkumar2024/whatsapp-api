// ============================================================================
// Public Help Center reader — UNAUTHENTICATED. Returns only PUBLISHED articles
// for a tenant, projected without editor fields. Tenant is identified by id in
// the path (subdomain/custom-domain hosting is a follow-up). Mounted ahead of
// the auth-required routers.
// ============================================================================

import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  getPublishedArticleBySlug,
  listPublishedArticles,
} from "../services/helpCenter.service";

const router = Router();

const tenantParam = z.string().trim().min(1).max(64);
const slugParam = z.string().trim().min(1).max(80);
const listQuerySchema = z.object({
  category: z.string().trim().min(1).max(80).optional(),
  locale: z.string().trim().min(2).max(10).optional(),
  search: z.string().trim().min(1).max(200).optional(),
});
const localeQuerySchema = z.object({ locale: z.string().trim().min(2).max(10).optional() });

router.get("/:tenantId/articles", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = tenantParam.parse(req.params.tenantId);
    const q = listQuerySchema.parse(req.query);
    res.json({ success: true, data: await listPublishedArticles(tenantId, q) });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/:tenantId/articles/:slug",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tenantId = tenantParam.parse(req.params.tenantId);
      const slug = slugParam.parse(req.params.slug);
      const { locale } = localeQuerySchema.parse(req.query);
      res.json({
        success: true,
        data: await getPublishedArticleBySlug(tenantId, slug, locale),
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
