import { csvEscape } from "../services/analyticsExport.service";
import { listContactImports, recordImportChunk } from "../services/contactImport.service";
import { enqueueBusinessWhatsAppAlert } from "../services/businessWhatsAppAlerts.service";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requireExportAllowed, requirePermission } from "../middleware/rbac";
import { redisRateLimit } from "../middleware/redisRateLimit";
import { isMaskedValue } from "../middleware/privacy";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { dealScope } from "../services/crmAccess.service";
import { assertContactQuota } from "../services/quota.service";
import { dispatchFlowTriggers, tagsAdded } from "../services/flow/flowTrigger.service";
import { LEAD_SOURCES } from "../services/contactSegment.service";
import {
  enrollContactForAddedTags,
  enrollContactsForCreatedTrigger,
} from "../services/dripSequence.service";
import { syncContactToCrms } from "../services/crmSync.service";
import { emitWebhookEvent } from "../services/webhook.service";
import { MANUAL_OPT_IN_SOURCES } from "../services/optIn.service";
import { previewConnectedContactSheet, previewPublicContactSheet } from "../services/contactSheetPreview.service";
import { requireFeature } from "../services/features.service";
import {
  conversationAssignmentScope,
  conversationReaderRoles,
} from "../services/conversationAccess";
import {
  mergeContacts,
  unmergeContact,
  getIdentityGroup,
} from "../services/contactMerge.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[1-9]\d{6,14}$/, "Phone number must be E.164 (e.g. +919876543210)");

const queryBoolean = z.enum(["true", "false"]).transform((value) => value === "true");

const lifecycleStages = [
  "LEAD",
  "PROSPECT",
  "CUSTOMER",
  "REPEAT_CUSTOMER",
  "VIP",
  "CHURNED",
] as const;

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  search: z.string().trim().min(1).max(80).optional(),
  tag: z.string().trim().optional(),
  optedOut: queryBoolean.optional(),
  source: z.enum(LEAD_SOURCES).optional(),
  lifecycleStage: z.enum(lifecycleStages).optional(),
  // Identity merge (T-043): merged alias contacts are hidden by default so
  // the list shows one row per person. Pass includeMerged=true to see all.
  includeMerged: queryBoolean.optional(),
});

// Where the team got consent, and when. Date only or full timestamp.
const optInSourceSchema = z.enum(MANUAL_OPT_IN_SOURCES);
const optInDateSchema = z.string().refine((v) => !Number.isNaN(Date.parse(v)) && Date.parse(v) <= Date.now() + 86_400_000, "Enter a valid date, not in the future.");

const createSchema = z.object({
  phoneNumber: phoneSchema,
  name: z.string().min(1).max(120),
  email: z.string().email().optional(),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  customFields: z.record(z.string(), z.unknown()).optional(),
  source: z.enum(LEAD_SOURCES).optional(),
  optInSource: optInSourceSchema.optional(),
  optedInAt: optInDateSchema.optional(),
});


const updateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  email: z.string().email().nullable().optional(),
  tags: z.array(z.string().min(1).max(40)).max(20).optional(),
  customFields: z.record(z.string(), z.unknown()).optional(),
  optedOut: z.boolean().optional(),
  lifecycleStage: z.enum(lifecycleStages).optional(),
  source: z.enum(LEAD_SOURCES).optional(),
  // Recording consent the team collected. Re-subscribing an opted-out
  // contact still goes through POST /:id/opt-in.
  optInSource: optInSourceSchema.nullable().optional(),
  optedInAt: optInDateSchema.nullable().optional(),
});

const optInSchema = z.object({
  consentConfirmed: z.literal(true),
  expectedOptedOutAt: z.string().datetime().nullable(),
});

const bulkImportSchema = z.object({
  contacts: z
    .array(
      z.object({
        phoneNumber: phoneSchema,
        name: z.string().min(1).max(120),
        email: z.string().email().optional(),
        tags: z.array(z.string()).optional(),
      }),
    )
    .min(1)
    .max(1000),
  /** Applied to every contact this import creates. */
  optIn: z.object({ source: optInSourceSchema, date: optInDateSchema }).optional(),
  /** Groups the chunks of one file in the import history. */
  batch: z.object({
    key: z.string().uuid(),
    label: z.string().trim().min(1).max(160),
    total: z.number().int().min(1).max(1_000_000),
    invalid: z.number().int().min(0).max(1_000_000),
  }).optional(),
});

// GET /contacts/imports — recent imports and how far each one got
router.get("/imports", requirePermission(Permissions.CONTACT_IMPORT), async (req: RequestWithAuth, res, next) => {
  try {
    res.json({ success: true, data: await listContactImports(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

// GET /contacts
router.get("/", requirePermission(Permissions.CONTACT_READ), async (req: RequestWithAuth, res, next) => {
  try {
    const q = listSchema.parse(req.query);
    const where: Record<string, unknown> = { tenantId: req.tenantId };
    if (q.search) {
      where.OR = [
        { name: { contains: q.search, mode: "insensitive" } },
        { phoneNumber: { contains: q.search } },
        { email: { contains: q.search, mode: "insensitive" } },
      ];
    }
    if (q.tag) where.tags = { has: q.tag };
    if (typeof q.optedOut === "boolean") where.optedOut = q.optedOut;
    if (q.source) where.source = q.source;
    if (q.lifecycleStage) where.lifecycleStage = q.lifecycleStage;
    // Hide merged aliases unless explicitly requested.
    if (!q.includeMerged) where.mergedIntoId = null;

    const [total, items] = await prisma.$transaction([
      prisma.contact.count({ where }),
      prisma.contact.findMany({
        where,
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        orderBy: { createdAt: "desc" },
      }),
    ]);

    res.json({
      success: true,
      data: items,
      pagination: {
        page: q.page,
        limit: q.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / q.limit)),
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /contacts/export.csv — must be before /:id to win Express matching
router.get(
  "/export.csv",
  requirePermission(Permissions.CONTACT_READ),
  requireExportAllowed,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const contacts = await prisma.contact.findMany({
        where: { tenantId: req.tenantId },
        orderBy: { createdAt: "desc" },
        take: 50_000,
      });

      const header = [
        "id",
        "name",
        "phoneNumber",
        "email",
        "tags",
        "source",
        "lifecycleStage",
        "optedOut",
        "aiScore",
        "lastInteractionAt",
        "createdAt",
      ];
      const lines: string[] = [header.join(",")];

      for (const c of contacts) {
        lines.push(
          [
            csvEscape(c.id),
            csvEscape(c.name),
            csvEscape(c.phoneNumber),
            csvEscape(c.email),
            csvEscape(c.tags.join("|")),
            csvEscape(c.source ?? ""),
            csvEscape(c.lifecycleStage),
            csvEscape(c.optedOut ? "true" : "false"),
            csvEscape(c.aiScore?.toString() ?? ""),
            csvEscape(c.lastInteractionAt?.toISOString() ?? ""),
            csvEscape(c.createdAt.toISOString()),
          ].join(","),
        );
      }

      const csv = lines.join("\n");
      const filename = `contacts-${new Date().toISOString().slice(0, 10)}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${filename}"`,
      );
      res.send(csv);
    } catch (err) {
      next(err);
    }
  },
);

// POST /contacts
router.post(
  "/",
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      const existing = await prisma.contact.findUnique({
        where: {
          tenantId_phoneNumber: {
            tenantId: req.tenantId!,
            phoneNumber: body.phoneNumber,
          },
        },
      });
      if (existing) {
        throw new ApiError(
          ErrorCodes.CONFLICT,
          409,
          "Contact with this phone number already exists.",
        );
      }

      // Gate on the tenant's contactLimit before insert. The dashboard
      // PlanQuotaBar shows this number; the API has to honor it.
      await assertContactQuota(req.tenantId!, 1);

      const contact = await prisma.contact.create({
        data: {
          tenantId: req.tenantId!,
          phoneNumber: body.phoneNumber,
          name: body.name,
          email: body.email,
          tags: body.tags,
          source: body.source ?? "MANUAL",
          customFields: body.customFields ? JSON.stringify(body.customFields) : null,
          optInSource: body.optInSource ?? null,
          optedInAt: body.optInSource ? (body.optedInAt ? new Date(body.optedInAt) : new Date()) : null,
        },
      });

      void enqueueBusinessWhatsAppAlert({
        tenantId: req.tenantId!,
        eventType: "NEW_CUSTOMER",
        referenceId: contact.id,
        details: "A new contact was added to your workspace.",
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Contact",
        resourceId: contact.id,
        newValues: { phoneNumber: contact.phoneNumber, name: contact.name },
        ...extractRequestMeta(req),
      });

      // Drip auto-enrollment: contact-created trigger + tag-added for any
      // tags supplied at creation. Both are no-throw helpers; failures log
      // but don't bubble up.
      void enrollContactsForCreatedTrigger(req.tenantId!, [contact.id]);
      if (contact.tags.length > 0) {
        void enrollContactForAddedTags({
          tenantId: req.tenantId!,
          contactId: contact.id,
          addedTags: contact.tags,
        });
      }

      // CRM sync: push to the connected CRMs. No-throw.
      void syncContactToCrms(req.tenantId!, {
        id: contact.id,
        name: contact.name,
        phoneNumber: contact.phoneNumber,
        email: contact.email,
      });

      res.status(201).json({ success: true, data: contact });
    } catch (err) {
      next(err);
    }
  },
);

// GET /contacts/:id
router.get(
  "/:id",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const canReadConversations = req.userRole && conversationReaderRoles.includes(req.userRole)
        && (!req.customRole || req.customRole.permissions.includes(Permissions.CONVERSATION_READ));
      const contact = await prisma.contact.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
        include: {
          leads: { where: { tenantId: req.tenantId, ...(req.userRole === "AGENT" ? {} : dealScope(req)) }, orderBy: { createdAt: "desc" }, take: 10 },
          conversations: {
            where: {
              tenantId: req.tenantId,
              ...(canReadConversations
                ? conversationAssignmentScope(req.userRole, req.userId, req.customRole)
                : { id: { in: [] } }),
            },
            orderBy: { lastMessageAt: "desc" },
            take: 5,
          },
        },
      });
      if (!contact) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
      }
      res.json({ success: true, data: contact });
    } catch (err) {
      next(err);
    }
  },
);

// POST /contacts/:id/opt-in — operator records explicit customer consent.
router.post(
  "/:id/opt-in",
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = optInSchema.parse(req.body);
      const tenantId = req.tenantId!;
      const contactId = req.params.id;
      const scope = { id: contactId, tenantId };
      const result = await prisma.contact.updateMany({
        where: {
          ...scope,
          optedOut: true,
          optedOutAt: body.expectedOptedOutAt === null ? null : new Date(body.expectedOptedOutAt),
        },
        data: { optedOut: false, optedOutAt: null, optedInAt: new Date(), optInSource: "manual" },
      });
      if (result.count === 0) {
        const contact = await prisma.contact.findFirst({ where: scope, select: { optedOut: true } });
        if (!contact) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
        if (contact.optedOut) {
          throw new ApiError(ErrorCodes.CONFLICT, 409, "The contact's opt-out changed. Refresh and confirm consent again.");
        }
        res.json({ success: true, data: { changed: false } });
        return;
      }

      await logAudit({
        tenantId,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Contact",
        resourceId: contactId,
        oldValues: { optedOut: true, optedOutAt: body.expectedOptedOutAt },
        newValues: { optedOut: false, optedOutAt: null, consentConfirmed: true },
        ...extractRequestMeta(req),
      });
      void dispatchFlowTriggers({
        tenantId,
        trigger: "opt_in",
        contactId,
        initialVars: { consentSource: "operator_confirmation" },
      });
      void emitWebhookEvent(tenantId, "CONTACT_OPTED_IN", { contactId, source: "manual", resubscribed: true });
      res.json({ success: true, data: { changed: true } });
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /contacts/:id
router.patch(
  "/:id",
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      // A member who sees masked numbers can't send one back as the new value.
      if (req.customRole?.maskPhone && isMaskedValue(req.body?.phoneNumber)) delete req.body.phoneNumber;
      const body = updateSchema.parse(req.body);
      const existing = await prisma.contact.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
      }
      // Clearing an opt-out needs the customer's consent, which only the
      // opt-in route asks for and records.
      if (body.optedOut === false && existing.optedOut) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "This contact opted out. Confirm their consent to subscribe them again.");
      }
      const updated = await prisma.contact.update({
        where: { id: existing.id },
        data: {
          ...body,
          optedInAt: body.optedInAt === undefined ? (body.optInSource ? new Date() : body.optInSource === null ? null : undefined)
            : body.optedInAt === null ? null : new Date(body.optedInAt),
          customFields: body.customFields ? JSON.stringify(body.customFields) : undefined,
          optedOutAt:
            body.optedOut === true && !existing.optedOut ? new Date() : undefined,
        },
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Contact",
        resourceId: updated.id,
        oldValues: { name: existing.name, tags: existing.tags },
        newValues: body,
        ...extractRequestMeta(req),
      });
      if (body.optedOut === true && !existing.optedOut) {
        void emitWebhookEvent(req.tenantId!, "CONTACT_OPTED_OUT", { contactId: updated.id, source: "manual" });
      }
      if (body.tags) {
        const added = tagsAdded(existing.tags, updated.tags);
        for (const tag of added) {
          void dispatchFlowTriggers({
            tenantId: req.tenantId!,
            trigger: "tag_added",
            contactId: updated.id,
            tag,
          });
        }
        if (added.length > 0) {
          void emitWebhookEvent(req.tenantId!, "CONTACT_TAGGED", { contactId: updated.id, phoneNumber: updated.phoneNumber, name: updated.name, addedTags: added, tags: updated.tags });
          void enrollContactForAddedTags({
            tenantId: req.tenantId!,
            contactId: updated.id,
            addedTags: added,
          });
        }
      }

      // Native CRM sync (T-039): re-push the updated contact. No-throw.
      void syncContactToCrms(req.tenantId!, {
        id: updated.id,
        name: updated.name,
        phoneNumber: updated.phoneNumber,
        email: updated.email,
      });

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /contacts/:id
router.delete(
  "/:id",
  requirePermission(Permissions.CONTACT_DELETE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.contact.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
      }
      await prisma.contact.delete({ where: { id: existing.id } });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "DELETE",
        resource: "Contact",
        resourceId: existing.id,
        oldValues: { phoneNumber: existing.phoneNumber, name: existing.name },
        ...extractRequestMeta(req),
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

const sheetPreviewSchema = z.union([
  z.object({ spreadsheetUrl: z.string().trim().url().max(2_048) }).strict(),
  z.object({ integrationId: z.string().cuid(), range: z.string().trim().min(1).max(160).optional() }).strict(),
]);
const sheetPreviewLimit = redisRateLimit({
  name: "contact-sheet-preview", windowMs: 60_000, max: 15, key: (req: RequestWithAuth) => req.tenantId ?? req.ip ?? "unknown",
});
const requirePrivateSheetFeature = requireFeature("integrations");
const requirePrivateSheetPermission = requirePermission(Permissions.INTEGRATION_MANAGE);

router.post(
  "/google-sheets/preview",
  requirePermission(Permissions.CONTACT_IMPORT),
  sheetPreviewLimit,
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const input = sheetPreviewSchema.parse(req.body);
      if ("integrationId" in input) {
        if (req.impersonating) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Private Google Sheets are unavailable during impersonation.");
        const authorize = (middleware: typeof requirePrivateSheetFeature | typeof requirePrivateSheetPermission) =>
          new Promise<void>((resolve, reject) => { void middleware(req, res, (err?: unknown) => err ? reject(err) : resolve()); });
        await authorize(requirePrivateSheetPermission);
        await authorize(requirePrivateSheetFeature);
      }
      const data = "integrationId" in input
        ? await previewConnectedContactSheet(req.tenantId!, input.integrationId, input.range)
        : await previewPublicContactSheet(input.spreadsheetUrl);
      res.set("Cache-Control", "private, no-store").json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

// POST /contacts/bulk-import — contacts mapped from CSV or Sheets
router.post(
  "/bulk-import",
  requirePermission(Permissions.CONTACT_IMPORT),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    let record = async (_outcome: { created: number; skipped: number; error?: string }) => {};
    try {
      const { contacts, optIn, batch } = bulkImportSchema.parse(req.body);
      // The history never decides whether contacts are saved.
      if (batch) record = (outcome) => recordImportChunk(req.tenantId!, req.userId!, batch, outcome)
        .catch((error) => console.warn("[contacts/bulk-import] history not saved:", (error as Error).message));
      const phoneNumbers = contacts.map((c) => c.phoneNumber);
      const existing = await prisma.contact.findMany({
        where: { tenantId: req.tenantId, phoneNumber: { in: phoneNumbers } },
        select: { phoneNumber: true },
      });
      const existingSet = new Set(existing.map((c) => c.phoneNumber));
      const toCreate = contacts.filter((c) => !existingSet.has(c.phoneNumber));

      if (toCreate.length === 0) {
        await record({ created: 0, skipped: contacts.length });
        res.json({
          success: true,
          data: { created: 0, skipped: contacts.length },
        });
        return;
      }

      // Gate the full batch in one check — bulk imports of 10k rows
      // would otherwise blow past the limit silently because
      // createMany doesn't observe individual creates.
      await assertContactQuota(req.tenantId!, toCreate.length);

      const result = await prisma.contact.createMany({
        data: toCreate.map((c) => ({
          tenantId: req.tenantId!,
          phoneNumber: c.phoneNumber,
          name: c.name,
          email: c.email ?? null,
          tags: c.tags ?? [],
          source: "IMPORT", // lead-source attribution (feeds Segments)
          optInSource: optIn?.source ?? null,
          optedInAt: optIn ? new Date(optIn.date) : null,
        })),
        skipDuplicates: true,
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Contact",
        newValues: { count: result.count, source: "bulk-import" },
        ...extractRequestMeta(req),
      });
      await record({ created: result.count, skipped: contacts.length - result.count });

      // Drip auto-enrollment. createMany doesn't return rows, so fetch the
      // freshly-inserted contacts back by phone number to feed into the
      // contact-created and tag-added triggers. This is best-effort; we
      // never block the import response on it.
      if (result.count > 0) {
        void (async () => {
          try {
            const created = await prisma.contact.findMany({
              where: {
                tenantId: req.tenantId!,
                phoneNumber: { in: toCreate.map((c) => c.phoneNumber) },
              },
              select: { id: true, tags: true },
            });
            const createdIds = created.map((c) => c.id);
            await enrollContactsForCreatedTrigger(req.tenantId!, createdIds);
            for (const c of created) {
              if (c.tags.length > 0) {
                await enrollContactForAddedTags({
                  tenantId: req.tenantId!,
                  contactId: c.id,
                  addedTags: c.tags,
                });
              }
            }
          } catch (err) {
            console.warn(
              "[contacts/bulk-import] drip auto-enroll skipped:",
              (err as Error).message,
            );
          }
        })();
      }

      res.status(201).json({
        success: true,
        data: { created: result.count, skipped: contacts.length - result.count },
      });
    } catch (err) {
      if (!res.headersSent) await record({ created: 0, skipped: 0, error: err instanceof ApiError ? err.message : "The import stopped. Try the remaining rows again." });
      next(err);
    }
  },
);

// --- Identity merge (T-043) -------------------------------------------------

// GET /contacts/:id/identities — the person's linked identities across channels.
router.get(
  "/:id/identities",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const data = await getIdentityGroup(req.tenantId!, req.params.id);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  },
);

// POST /contacts/:id/merge { aliasId } — link aliasId into this contact.
router.post(
  "/:id/merge",
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { aliasId } = z.object({ aliasId: z.string().cuid() }).parse(req.body);
      const result = await mergeContacts(req.tenantId!, req.params.id, aliasId);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Contact",
        resourceId: req.params.id,
        newValues: { merged: aliasId, ...result },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// POST /contacts/:id/unmerge — detach this contact from its primary.
router.post(
  "/:id/unmerge",
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await unmergeContact(req.tenantId!, req.params.id);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Contact",
        resourceId: req.params.id,
        newValues: { unmerged: true },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: { unmerged: true } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
