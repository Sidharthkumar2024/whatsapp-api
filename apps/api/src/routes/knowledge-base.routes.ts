import { validateKnowledgeArchive } from "../services/knowledgeArchiveLimits";
import { redisRateLimit } from "../middleware/redisRateLimit";
import { prisma, Prisma } from "@nexaflow/db";
import { previewKnowledgeWebSource } from "../services/knowledgeWebSource";
import { raw, Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { requireFeature } from "../services/features.service";
import {
  archiveEntry,
  createEntry,
  deleteEntry,
  getEntry,
  listEntries,
  publishEntry,
  restoreEntryToDraft,
  updateEntry,
} from "../services/knowledgeBase.service";
import {
  embedKnowledgeBaseEntry,
  embedStaleKnowledgeBaseEntries,
  enqueueKnowledgeBaseEmbedding,
  retrieveKnowledge,
} from "../services/knowledgeBaseEmbedding.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("knowledgeBase"));
router.use(requirePermission(Permissions.KNOWLEDGE_BASE_MANAGE));

const categorySchema = z.enum([
  "FAQ",
  "SERVICE",
  "PRODUCT",
  "POLICY",
  "HOURS",
  "LOCATION",
  "OTHER",
]);

const listSchema = z.object({
  knowledgeBaseId: z.string().cuid().optional(),
  unfiled: z.literal("true").transform(() => true).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED", "ALL"]).optional(),
  category: categorySchema.optional(),
  search: z.string().trim().max(200).optional(),
});

const createSchema = z.object({
  knowledgeBaseId: z.string().cuid().optional(),
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(50_000),
  summary: z.string().trim().max(1000).optional(),
  category: categorySchema.optional(),
  tags: z.array(z.string()).max(20).optional(),
  source: z.string().trim().max(40).optional(),
  sourceUrl: z.string().url().optional().or(z.literal("")),
  resyncInterval: z.enum(["daily", "weekly", "monthly"]).nullable().optional(),
  publish: z.boolean().optional(),
});

const updateSchema = createSchema.partial().omit({ publish: true, knowledgeBaseId: true });

const embedStaleSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  async: z.boolean().optional(),
});

const retrieveSchema = z.object({
  knowledgeBaseId: z.string().cuid().optional(),
  query: z.string().trim().min(1).max(1000),
  limit: z.number().int().min(1).max(10).optional(),
  category: categorySchema.optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});

function scheduleEmbedding(tenantId: string, entryId: string): void {
  void enqueueKnowledgeBaseEmbedding({ tenantId, entryId }).catch((err) => {
    console.error("[knowledge-base] failed to enqueue embedding job", err);
  });
}

router.get("/collections", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await prisma.knowledgeBase.findMany({
      where: { tenantId: req.tenantId! }, orderBy: { name: "asc" },
      include: { _count: { select: { entries: true } } },
    });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

router.post("/collections", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = z.object({ name: z.string().trim().min(1).max(100), description: z.string().trim().max(500).optional() }).parse(req.body);
    const data = await prisma.knowledgeBase.create({ data: { tenantId: req.tenantId!, ...body } });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "KnowledgeBase", resourceId: data.id, ...extractRequestMeta(req) });
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"
      ? new ApiError(ErrorCodes.CONFLICT, 409, "A knowledge base with this name already exists.")
      : error);
  }
});

router.patch("/collections/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = z.object({ name: z.string().trim().min(1).max(100), description: z.string().trim().max(500).nullable() }).parse(req.body);
    const data = await prisma.knowledgeBase.update({
      where: { tenantId_id: { tenantId: req.tenantId!, id: req.params.id } },
      data: body,
      include: { _count: { select: { entries: true } } },
    });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "KnowledgeBase", resourceId: data.id, ...extractRequestMeta(req) });
    res.json({ success: true, data });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return next(new ApiError(ErrorCodes.CONFLICT, 409, "A knowledge base with this name already exists."));
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return next(new ApiError(ErrorCodes.NOT_FOUND, 404, "Knowledge base not found."));
    }
    next(error);
  }
});

router.delete("/collections/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await prisma.knowledgeBase.delete({ where: { tenantId_id: { tenantId: req.tenantId!, id: req.params.id } } });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "KnowledgeBase", resourceId: req.params.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: null });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
      return next(new ApiError(ErrorCodes.CONFLICT, 409, "Delete or move this knowledge base’s sources before deleting it."));
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return next(new ApiError(ErrorCodes.NOT_FOUND, 404, "Knowledge base not found."));
    }
    next(error);
  }
});

router.get(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const query = listSchema.parse(req.query);
      const result = await listEntries(req.tenantId!, query);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

const limitFilePreviews = redisRateLimit({ name: "knowledge-file-preview", windowMs: 60_000, max: 12, key: req => (req as RequestWithAuth).tenantId! });
let activeFilePreviews = 0;

router.post("/preview-file", limitFilePreviews, raw({ type: "application/octet-stream", limit: "20mb" }), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const extension = z.enum(["pdf", "docx", "txt", "md", "csv", "xlsx"]).parse(req.query.extension);
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a non-empty file.");
    }
    if (activeFilePreviews >= 2) {
      res.setHeader("Retry-After", "10");
      throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "File processing is busy. Try again shortly.");
    }
    activeFilePreviews += 1;
    let content: string;
    try {
      if (extension === "docx" || extension === "xlsx") await validateKnowledgeArchive(req.body);
      if (extension === "pdf") {
        const { extractText } = await import("unpdf");
        content = (await extractText(new Uint8Array(req.body), { mergePages: true })).text;
      } else if (extension === "docx") {
        const { extractRawText } = await import("mammoth");
        content = (await extractRawText({ buffer: req.body })).value;
      } else if (extension === "xlsx") {
        const { default: { Workbook } } = await import("exceljs");
        const workbook = new Workbook();
        await workbook.xlsx.load(req.body as unknown as Parameters<typeof workbook.xlsx.load>[0]);
        const lines: string[] = [];
        for (const sheet of workbook.worksheets) {
          lines.push(sheet.name);
          sheet.eachRow(row => { lines.push(row.values instanceof Array ? row.values.slice(1).map((_, index) => row.getCell(index + 1).text).join(" · ") : ""); });
        }
        content = lines.join("\n");
      } else {
        content = req.body.toString("utf8");
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Could not read the file. Check that it opens and matches its extension.");
    } finally {
      activeFilePreviews -= 1;
    }
    content = content.trim();
    if (!content || content.length > 50_000) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The file must contain 1–50,000 characters of readable text. Scanned PDFs need OCR.");
    }
    res.set("Cache-Control", "no-store").json({ success: true, data: { content } });
  } catch (error) {
    next(error);
  }
});

router.post("/preview-web-source", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { url, type } = z.object({
      url: z.string().url().max(2000).refine(value => value.startsWith("https://"), "Enter a public HTTPS URL."),
      type: z.enum(["page", "website"]),
    }).parse(req.body);
    const data = await previewKnowledgeWebSource(url, type === "website");
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

router.post("/:id/resync", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const current = await getEntry(req.tenantId!, req.params.id);
    if (!current.sourceUrl?.startsWith("https://") || (current.source !== "page" && current.source !== "website")) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Only imported Page and Website sources can be re-synced.");
    }
    const { content } = await previewKnowledgeWebSource(current.sourceUrl, current.source === "website");
    const entry = await updateEntry(req.tenantId!, current.id, { content });
    if (entry.status === "PUBLISHED" && entry.needsEmbedding) scheduleEmbedding(req.tenantId!, entry.id);
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "KnowledgeBaseEntry", resourceId: entry.id, ...extractRequestMeta(req) });
    res.json({ success: true, data: entry });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      const entry = await createEntry(req.tenantId!, body);
      if (entry.status === "PUBLISHED") scheduleEmbedding(req.tenantId!, entry.id);

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "KnowledgeBaseEntry",
        resourceId: entry.id,
        newValues: {
          title: entry.title,
          category: entry.category,
          status: entry.status,
        },
        ...extractRequestMeta(req),
      });

      res.status(201).json({ success: true, data: entry });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/embed-stale",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = embedStaleSchema.parse(req.body ?? {});
      if (body.async) {
        await enqueueKnowledgeBaseEmbedding({
          kind: "embed-stale",
          tenantId: req.tenantId!,
          limit: body.limit,
        });
        res.status(202).json({
          success: true,
          data: { queued: true, limit: body.limit },
        });
        return;
      }

      const result = await embedStaleKnowledgeBaseEntries(
        req.tenantId!,
        body.limit,
      );
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "KnowledgeBaseEntry",
        newValues: {
          embeddingBatch: {
            embedded: result.embedded,
            failed: result.failed,
            checked: result.checked,
          },
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/retrieve",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = retrieveSchema.parse(req.body);
      const result = await retrieveKnowledge(req.tenantId!, body);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const entry = await getEntry(req.tenantId!, req.params.id);
      res.json({ success: true, data: entry });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      if (Object.keys(body).length === 0) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "PATCH body must include at least one field.",
        );
      }

      const entry = await updateEntry(req.tenantId!, req.params.id, body);
      if (entry.status === "PUBLISHED" && entry.needsEmbedding) {
        scheduleEmbedding(req.tenantId!, entry.id);
      }

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "KnowledgeBaseEntry",
        resourceId: entry.id,
        newValues: { fieldsUpdated: Object.keys(body) },
        ...extractRequestMeta(req),
      });

      res.json({ success: true, data: entry });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/embed",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const result = await embedKnowledgeBaseEntry(req.tenantId!, req.params.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "KnowledgeBaseEntry",
        resourceId: result.id,
        newValues: {
          embeddingModel: result.embeddingModel,
          embeddingVectorLength: result.embeddingVectorLength,
          stale: result.stale,
        },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/publish",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const entry = await publishEntry(req.tenantId!, req.params.id);
      scheduleEmbedding(req.tenantId!, entry.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "KnowledgeBaseEntry",
        resourceId: entry.id,
        newValues: { lifecycle: "PUBLISHED" },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: entry });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/archive",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const entry = await archiveEntry(req.tenantId!, req.params.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "KnowledgeBaseEntry",
        resourceId: entry.id,
        newValues: { lifecycle: "ARCHIVED" },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: entry });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/:id/restore",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const entry = await restoreEntryToDraft(req.tenantId!, req.params.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "KnowledgeBaseEntry",
        resourceId: entry.id,
        newValues: { lifecycle: "DRAFT (restored)" },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: entry });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/:id",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await deleteEntry(req.tenantId!, req.params.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "KnowledgeBaseEntry",
        resourceId: req.params.id,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
