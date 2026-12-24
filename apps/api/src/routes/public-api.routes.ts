import { enqueueBusinessWhatsAppAlert } from "../services/businessWhatsAppAlerts.service";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, LeadStatus } from "@nexaflow/shared";
import {
  requireApiKey,
  RequestWithApiKey,
} from "../middleware/apiKeyAuth";
import { emitWebhookEvent } from "../services/webhook.service";
import { dispatchFlowTriggers, dispatchLeadStageChange } from "../services/flow/flowTrigger.service";
import { startFlowRun } from "../services/flow/engine";
import { acceptIncomingFlowWebhook, incomingTriggerNamePattern } from "../services/flow/incomingWebhook.service";
import { sendTemplateToPhone } from "../services/templateSend.service";
import exactTemplateRoutes from "./public-template-exact.routes";
import { recordOptIn } from "../services/optIn.service";
import { conversationNumberScope, resolveApiNumber, sendApiText } from "../services/publicApiSend.service";
import { recordReminderEvent } from "../services/reminderEvents.service";
import { EVENT_NAME } from "../services/reminderRules";
import { normalizePhone } from "../services/templateSend.service";
import { exactTemplateApi } from "../services/exactTemplateApi.service";
import { exactTemplateSelectionSchema, exactTemplateSendSchema } from "../services/exactTemplateApiContract";

const router = Router();

router.use(requireApiKey);

// Additive Chair Manage contract. Legacy name-based sends remain unchanged.
router.get("/templates/:templateId/exact", async (req: RequestWithApiKey, res, next) => {
  try {
    const selection = exactTemplateSelectionSchema.parse(req.query);
    const templateId = z.string().regex(/^[A-Za-z0-9_-]{1,191}$/u).parse(req.params.templateId);
    const data = await exactTemplateApi.proof({ tenantId: req.tenantId!, apiKeyId: req.apiKeyId! }, { ...selection, templateId });
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ success: true, data });
  } catch (error) { next(error); }
});
router.post("/messages/template-exact", async (req: RequestWithApiKey, res, next) => {
  try {
    const data = await exactTemplateApi.send({ tenantId: req.tenantId!, apiKeyId: req.apiKeyId! }, exactTemplateSendSchema.parse(req.body));
    res.status(data.duplicate ? 200 : 202).json({ success: true, data });
  } catch (error) { next(error); }
});
// Production already keeps its event ledger in ApiTemplateSendAttempt, so the
// handlers above answer first. Switching ledgers could send an event twice.
router.use(exactTemplateRoutes);

const numberIdSchema = z.string().trim().min(1).max(40);

/** ADR-088: a key tied to one number only reads that number's chats. */
async function keyConversationScope(req: RequestWithApiKey) {
  return req.apiKeyNumberId ? [await conversationNumberScope(req.tenantId!, req.apiKeyNumberId)] : [];
}

function requireWorkspaceKeyForApiAutomation(req: RequestWithApiKey) {
  if (req.apiKeyNumberId) {
    throw new ApiError(ErrorCodes.NUMBER_NOT_ALLOWED, 403, "This automation can use the workspace's primary number after it changes. Use a workspace API key for this endpoint.");
  }
}

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[1-9]\d{6,14}$/, "Phone number must be E.164 (e.g. +919876543210)");

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const contactListSchema = paginationSchema.extend({
  search: z.string().trim().min(1).max(80).optional(),
  tag: z.string().trim().min(1).max(40).optional(),
  optedOut: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
});

const lifecycleStages = [
  "LEAD",
  "PROSPECT",
  "CUSTOMER",
  "REPEAT_CUSTOMER",
  "VIP",
  "CHURNED",
] as const;

const contactCreateSchema = z.object({
  phoneNumber: phoneSchema,
  name: z.string().trim().min(1).max(120),
  email: z.string().email().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  customFields: z.record(z.string(), z.unknown()).optional(),
  /** true = the contact gave consent; recorded with source "api". */
  optedIn: z.boolean().optional(),
});

const contactUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().email().nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  customFields: z.record(z.string(), z.unknown()).nullable().optional(),
  optedOut: z.boolean().optional(),
  /** true = consent given: clears an opt-out, starts Opt-in chatbots. */
  optedIn: z.boolean().optional(),
  lifecycleStage: z.enum(lifecycleStages).optional(),
}).refine((b) => !(b.optedIn && b.optedOut), "Send either optedIn or optedOut, not both.");

const leadListSchema = paginationSchema.extend({
  status: z.nativeEnum(LeadStatus).optional(),
  contactId: z.string().cuid().optional(),
});

const leadCreateSchema = z.object({
  contactId: z.string().cuid(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  value: z.number().nonnegative().optional(),
  probability: z.number().min(0).max(1).optional(),
});

const leadUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  status: z.nativeEnum(LeadStatus).optional(),
  value: z.number().nonnegative().nullable().optional(),
  probability: z.number().min(0).max(1).nullable().optional(),
});

const conversationListSchema = paginationSchema.extend({
  contactId: z.string().cuid().optional(),
  active: z.enum(["true", "false", "1", "0"]).transform(value => ["true", "1"].includes(value)).optional(),
});

function pagination(page: number, limit: number, total: number) {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

router.get(
  "/status",
  (req: RequestWithApiKey, res: Response, _next: NextFunction) => {
    res.json({
      success: true,
      data: {
        ok: true,
        tenantId: req.tenantId,
        apiKeyId: req.apiKeyId,
        apiKeyName: req.apiKeyName,
        rateLimit: req.apiKeyRateLimit,
        wabaNumberId: req.apiKeyNumberId ?? null,
        timestamp: new Date().toISOString(),
      },
    });
  },
);

// GET /numbers — WhatsApp numbers this key can send from (ADR-088).
router.get(
  "/numbers",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const numbers = await prisma.wabaNumber.findMany({
        where: {
          tenantId: req.tenantId!,
          status: "ACTIVE",
          ...(req.apiKeyNumberId ? { id: req.apiKeyNumberId } : {}),
        },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        select: { id: true, label: true, displayPhoneNumber: true, isPrimary: true },
      });
      res.json({
        success: true,
        data: numbers.map((n) => ({
          wabaNumberId: n.id, label: n.label, phoneNumber: n.displayPhoneNumber, isMain: n.isPrimary,
          isDefaultForKey: req.apiKeyNumberId ? true : n.isPrimary,
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/contacts",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const q = contactListSchema.parse(req.query);
      const where: Record<string, unknown> = { tenantId: req.tenantId! };
      if (q.search) {
        where.OR = [
          { name: { contains: q.search, mode: "insensitive" } },
          { phoneNumber: { contains: q.search } },
          { email: { contains: q.search, mode: "insensitive" } },
        ];
      }
      if (q.tag) where.tags = { has: q.tag };
      if (typeof q.optedOut === "boolean") where.optedOut = q.optedOut;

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
        pagination: pagination(q.page, q.limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/contacts",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const body = contactCreateSchema.parse(req.body);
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

      const contact = await prisma.contact.create({
        data: {
          tenantId: req.tenantId!,
          phoneNumber: body.phoneNumber,
          name: body.name,
          email: body.email,
          tags: body.tags,
          source: "API", // lead-source attribution (feeds Segments)
          customFields: body.customFields ? JSON.stringify(body.customFields) : null,
          ...(body.optedIn ? { optedInAt: new Date(), optInSource: "api" } : {}),
        },
      });
      void enqueueBusinessWhatsAppAlert({
        tenantId: req.tenantId!,
        eventType: "NEW_CUSTOMER",
        referenceId: contact.id,
        details: "A new contact was added through the API.",
      });
      if (body.optedIn) {
        void emitWebhookEvent(req.tenantId!, "CONTACT_OPTED_IN", { contactId: contact.id, source: "api", resubscribed: false });
      }

      res.status(201).json({ success: true, data: contact });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/contacts/:id",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const numberScope = await keyConversationScope(req);
      const contact = await prisma.contact.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId! },
        include: {
          leads: { orderBy: { createdAt: "desc" }, take: 10 },
          conversations: { where: { AND: numberScope }, orderBy: { lastMessageAt: "desc" }, take: 5 },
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

router.patch(
  "/contacts/:id",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const body = contactUpdateSchema.parse(req.body);
      // Opt-in can start a contact-only flow using the workspace primary.
      if (body.optedIn) requireWorkspaceKeyForApiAutomation(req);
      const existing = await prisma.contact.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId! },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
      }

      const contact = await prisma.contact.update({
        where: { id: existing.id },
        data: {
          name: body.name,
          email: body.email,
          tags: body.tags,
          customFields:
            body.customFields === undefined
              ? undefined
              : body.customFields === null
                ? null
                : JSON.stringify(body.customFields),
          optedOut: body.optedOut,
          optedOutAt:
            body.optedOut === true
              ? new Date()
              : body.optedOut === false
                ? null
                : undefined,
          lifecycleStage: body.lifecycleStage,
        },
      });
      let result = contact;
      if (body.optedIn) {
        const r = await recordOptIn({ tenantId: req.tenantId!, contactId: existing.id, source: "api" });
        if (r.changed) {
          void dispatchFlowTriggers({ tenantId: req.tenantId!, trigger: "opt_in", contactId: existing.id, initialVars: { consentSource: "api" } });
          void emitWebhookEvent(req.tenantId!, "CONTACT_OPTED_IN", { contactId: existing.id, source: "api", resubscribed: r.resubscribed });
        }
        result = (await prisma.contact.findUnique({ where: { id: existing.id } })) ?? contact;
      }
      if (body.optedOut === true && !existing.optedOut) {
        void emitWebhookEvent(req.tenantId!, "CONTACT_OPTED_OUT", { contactId: existing.id, source: "api" });
      }

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/leads",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const q = leadListSchema.parse(req.query);
      const where = {
        tenantId: req.tenantId!,
        status: q.status,
        contactId: q.contactId,
      };
      const [total, items] = await prisma.$transaction([
        prisma.lead.count({ where }),
        prisma.lead.findMany({
          where,
          skip: (q.page - 1) * q.limit,
          take: q.limit,
          orderBy: { updatedAt: "desc" },
          include: { contact: true, assignee: { select: { id: true, name: true } } },
        }),
      ]);

      res.json({
        success: true,
        data: items,
        pagination: pagination(q.page, q.limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/leads",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const body = leadCreateSchema.parse(req.body);
      requireWorkspaceKeyForApiAutomation(req);
      const contact = await prisma.contact.findFirst({
        where: { id: body.contactId, tenantId: req.tenantId! },
      });
      if (!contact) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
      }

      const lead = await prisma.lead.create({
        data: {
          tenantId: req.tenantId!,
          contactId: contact.id,
          title: body.title,
          description: body.description,
          value: body.value,
          probability: body.probability,
          status: LeadStatus.NEW,
        },
        include: { contact: true },
      });

      void emitWebhookEvent(req.tenantId!, "LEAD_CREATED", {
        leadId: lead.id,
        contactId: lead.contactId,
        title: lead.title,
        value: lead.value,
        source: "public_api",
      });
      void dispatchFlowTriggers({
        tenantId: req.tenantId!,
        trigger: "lead_created",
        contactId: lead.contactId,
        initialVars: {
          leadId: lead.id,
          leadTitle: lead.title,
          source: "public_api",
        },
      });

      res.status(201).json({ success: true, data: lead });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/leads/:id",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const lead = await prisma.lead.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId! },
        include: { contact: true, assignee: { select: { id: true, name: true } } },
      });
      if (!lead) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Lead not found.");
      }
      res.json({ success: true, data: lead });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/leads/:id",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const body = leadUpdateSchema.parse(req.body);
      if (body.status !== undefined) requireWorkspaceKeyForApiAutomation(req);
      const existing = await prisma.lead.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId! },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Lead not found.");
      }

      const closingNow =
        body.status === LeadStatus.CLOSED_WON || body.status === LeadStatus.CLOSED_LOST;
      const lead = await prisma.lead.update({
        where: {
          id: existing.id,
          tenantId: existing.tenantId,
          status: body.status === undefined ? undefined : existing.status,
        },
        data: {
          title: body.title,
          description: body.description,
          status: body.status,
          value: body.value,
          probability: body.probability,
          closedAt: closingNow ? new Date() : undefined,
          closedWonAt: body.status === LeadStatus.CLOSED_WON ? new Date() : undefined,
        },
        include: { contact: true, assignee: { select: { id: true, name: true } } },
      }).catch((error: unknown) => {
        if ((error as { code?: string } | null)?.code === "P2025") {
          throw new ApiError(ErrorCodes.CONFLICT, 409, "This lead changed. Refresh it before updating.");
        }
        throw error;
      });

      if (body.status !== undefined) dispatchLeadStageChange(lead, existing.status);
      res.json({ success: true, data: lead });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/conversations",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const q = conversationListSchema.parse(req.query);
      const where = {
        tenantId: req.tenantId!,
        contactId: q.contactId,
        isActive: q.active,
        AND: await keyConversationScope(req),
      };
      const [total, items] = await prisma.$transaction([
        prisma.conversation.count({ where }),
        prisma.conversation.findMany({
          where,
          skip: (q.page - 1) * q.limit,
          take: q.limit,
          orderBy: [{ lastMessageAt: "desc" }, { createdAt: "desc" }],
          include: {
            contact: true,
            agent: { select: { id: true, name: true } },
            messages: { orderBy: { createdAt: "desc" }, take: 1 },
          },
        }),
      ]);

      res.json({
        success: true,
        data: items,
        pagination: pagination(q.page, q.limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

// Poll a stored outbound WhatsApp receipt without exposing message contents.
router.get("/messages/:id", async (req: RequestWithApiKey, res, next) => {
  try {
    const id = z.string().regex(/^[A-Za-z0-9_-]{1,191}$/u).parse(req.params.id);
    res.setHeader("Cache-Control", "private, no-store");
    const data = await prisma.message.findFirst({
      where: {
        id, direction: "OUTBOUND",
        conversation: { tenantId: req.tenantId!, channel: "WHATSAPP", AND: await keyConversationScope(req) },
      },
      select: { id: true, status: true, createdAt: true, deliveredAt: true, readAt: true },
    });
    if (!data) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Message not found.");
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

router.get(
  "/conversations/:id/messages",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const q = paginationSchema.parse(req.query);
      const conversation = await prisma.conversation.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId!, AND: await keyConversationScope(req) },
        select: { id: true },
      });
      if (!conversation) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
      }

      const [total, items] = await prisma.$transaction([
        prisma.message.count({ where: { conversationId: conversation.id } }),
        prisma.message.findMany({
          where: { conversationId: conversation.id },
          skip: (q.page - 1) * q.limit,
          take: q.limit,
          orderBy: { createdAt: "desc" },
        }),
      ]);

      res.json({
        success: true,
        data: items,
        pagination: pagination(q.page, q.limit, total),
      });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// No-code actions (Phase 3 — Zapier / Make / n8n). One POST each, plain
// JSON, designed to be wired as a Zap action without custom code:
//   POST /messages/template — send an approved template to a phone number
//   POST /flows/trigger     — start a chatbot flow for a contact
// ----------------------------------------------------------------------------

const sendTemplateApiSchema = z.object({
  phoneNumber: phoneSchema,
  templateName: z.string().trim().min(1).max(120),
  languageCode: z.string().trim().min(2).max(15).default("en"),
  bodyParams: z.array(z.string().max(1000)).max(20).optional(),
  /** Contact display name if the number is new to the CRM. */
  name: z.string().trim().min(1).max(120).optional(),
  /** Send from this WhatsApp number (ADR-088); default the key's or the main number. */
  wabaNumberId: numberIdSchema.optional(),
});

const sendTextApiSchema = z.object({
  phoneNumber: phoneSchema,
  text: z.string().min(1).max(4096).refine((v) => v.trim().length > 0, "text can't be empty."),
  wabaNumberId: numberIdSchema.optional(),
}).strict();

router.post(
  "/messages/template",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const body = sendTemplateApiSchema.parse(req.body);
      const wabaNumberId = await resolveApiNumber(req.tenantId!, req.apiKeyNumberId, body.wabaNumberId);
      const result = await sendTemplateToPhone({
        wabaNumberId,
        tenantId: req.tenantId!,
        phoneNumber: body.phoneNumber,
        templateName: body.templateName,
        languageCode: body.languageCode,
        bodyParams: body.bodyParams,
        contactName: body.name,
        reason: `Public API template send (key ${req.apiKeyName ?? req.apiKeyId})`,
        contactSource: "API",
      });
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// POST /messages/text — free-form text inside the 24-hour window (ADR-088).
// 409 WINDOW_CLOSED outside it; 403 OPTED_OUT for opted-out contacts.
router.post(
  "/messages/text",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const body = sendTextApiSchema.parse(req.body);
      const result = await sendApiText({
        tenantId: req.tenantId!,
        phoneNumber: body.phoneNumber,
        text: body.text,
        keyNumberId: req.apiKeyNumberId,
        requestedNumberId: body.wabaNumberId,
        keyName: req.apiKeyName ?? req.apiKeyId,
      });
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

// POST /reminders/events — start or stop "event" reminders (ADR-090), e.g.
// cart_abandoned / order_placed from a store without a built-in integration.
const reminderEventSchema = z.object({
  phoneNumber: phoneSchema,
  event: z.string().regex(EVENT_NAME, "event: lower-case letters, digits and underscores, starting with a letter"),
  /** Your id for the event; sending it again is ignored. */
  eventId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/).optional(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  /** Values for the template, e.g. { "checkout_url": "…" } → {{checkout_url}}. */
  data: z.record(z.string(), z.union([z.string().max(300), z.number(), z.boolean()]))
    .refine((d) => Object.keys(d).length <= 20, "data: at most 20 values")
    .optional(),
}).strict();

router.post(
  "/reminders/events",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const body = reminderEventSchema.parse(req.body);
      const occurredAt = body.occurredAt ? new Date(body.occurredAt) : new Date();
      const now = Date.now();
      if (occurredAt.getTime() > now + 5 * 60_000 || occurredAt.getTime() < now - 7 * 86_400_000) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "occurredAt must be within the last 7 days.");
      }
      requireWorkspaceKeyForApiAutomation(req);
      const phoneNumber = normalizePhone(body.phoneNumber);
      const contact = await prisma.contact.upsert({
        where: { tenantId_phoneNumber: { tenantId: req.tenantId!, phoneNumber } },
        update: {},
        create: { tenantId: req.tenantId!, phoneNumber, name: body.name ?? phoneNumber, tags: [], source: "API" },
        select: { id: true },
      });
      const recorded = await recordReminderEvent({
        tenantId: req.tenantId!, contactId: contact.id, name: body.event, externalId: body.eventId ?? null,
        occurredAt, data: body.data, source: "API",
      });
      res.status(recorded.duplicate ? 200 : 201).json({
        success: true,
        data: { id: recorded.id, contactId: contact.id, duplicate: recorded.duplicate, startsReminders: recorded.starts, stopsReminders: recorded.stops },
      });
    } catch (err) {
      next(err);
    }
  },
);

const triggerFlowSchema = z
  .object({
    flowId: z.string().cuid(),
    contactId: z.string().cuid().optional(),
    phoneNumber: phoneSchema.optional(),
    vars: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((b) => b.contactId || b.phoneNumber, {
    message: "Provide contactId or phoneNumber.",
  });

router.post(
  "/flows/trigger",
  async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
    try {
      const body = triggerFlowSchema.parse(req.body);
      requireWorkspaceKeyForApiAutomation(req);

      let contactId = body.contactId ?? null;
      if (!contactId && body.phoneNumber) {
        const normalized = `+${body.phoneNumber.replace(/^\+/, "")}`;
        const contact = await prisma.contact.upsert({
          where: {
            tenantId_phoneNumber: {
              tenantId: req.tenantId!,
              phoneNumber: normalized,
            },
          },
          update: {},
          create: {
            tenantId: req.tenantId!,
            phoneNumber: normalized,
            name: normalized,
            tags: [],
            source: "API",
          },
          select: { id: true },
        });
        contactId = contact.id;
      } else if (contactId) {
        const contact = await prisma.contact.findFirst({
          where: { id: contactId, tenantId: req.tenantId! },
          select: { id: true },
        });
        if (!contact) {
          throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
        }
      }

      const runId = await startFlowRun({
        tenantId: req.tenantId!,
        flowId: body.flowId,
        contactId,
        initialVars: { ...(body.vars ?? {}), source: "public_api" },
      });

      res.status(201).json({ success: true, data: { runId } });
    } catch (err) {
      next(err);
    }
  },
);

const incomingFlowWebhookSchema = z.object({
  eventId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  contactId: z.string().cuid(),
  flowId: z.string().cuid().optional(),
  triggerName: z.string().regex(incomingTriggerNamePattern).optional(),
  vars: z.record(z.string(), z.unknown()).optional(),
}).strict().refine((body) => Boolean(body.flowId) !== Boolean(body.triggerName), {
  message: "Provide exactly one of flowId or triggerName.",
});

router.post("/flows/webhook", async (req: RequestWithApiKey, res: Response, next: NextFunction) => {
  try {
    const { flowId, triggerName, ...body } = incomingFlowWebhookSchema.parse(req.body);
    requireWorkspaceKeyForApiAutomation(req);
    const result = await acceptIncomingFlowWebhook({
      tenantId: req.tenantId!, ...body,
      ...(flowId ? { flowId } : { triggerName: triggerName! }),
    });
    res.status(result.duplicate ? 200 : 202).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

export default router;
