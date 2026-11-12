// ============================================================================
// Global search (T-112): GET /api/v1/search?q=...
//
// One box, two result groups: contacts (ES multi-match, Prisma-contains
// fallback) and messages (ES match; empty with a `degraded` flag when ES
// is down — Prisma `contains` over the whole Message table is exactly the
// full-scan T-112 exists to eliminate, so we don't fall back there).
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { conversationAssignmentScope, conversationReaderRoles } from "../services/conversationAccess";
import { searchContactIds, searchMessages } from "../services/search.service";

const router = Router();
router.use(requireAuth, requireTenantScope);

const querySchema = z.object({
  q: z.string().trim().min(2).max(120),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

router.get(
  "/",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { q, limit } = querySchema.parse(req.query);
      const tenantId = req.tenantId!;

      // ---- Contacts (ES ranked → hydrate; fallback to contains) ----
      let degraded = false;
      let contacts: unknown[] = [];
      const hits = await searchContactIds(tenantId, q, limit);
      if (hits) {
        const rows = await prisma.contact.findMany({
          where: { id: { in: hits.map((h) => h.id) }, tenantId },
          select: {
            id: true,
            name: true,
            phoneNumber: true,
            email: true,
            tags: true,
            lifecycleStage: true,
          },
        });
        const byId = new Map(rows.map((r) => [r.id, r]));
        contacts = hits
          .map((h) => byId.get(h.id))
          .filter((r): r is NonNullable<typeof r> => Boolean(r));
      } else {
        degraded = true;
        contacts = await prisma.contact.findMany({
          where: {
            tenantId,
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { phoneNumber: { contains: q } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          },
          take: limit,
          orderBy: { updatedAt: "desc" },
          select: {
            id: true,
            name: true,
            phoneNumber: true,
            email: true,
            tags: true,
            lifecycleStage: true,
          },
        });
      }

      // Elasticsearch ranks candidates. Current database rows enforce who can
      // read the conversation, including assignments changed since indexing.
      const messageHits = req.userRole && conversationReaderRoles.includes(req.userRole)
        && (!req.customRole || req.customRole.permissions.includes(Permissions.CONVERSATION_READ))
        ? (await searchMessages(tenantId, q, limit)) ?? []
        : [];
      const messageRows = messageHits.length
        ? await prisma.message.findMany({
            where: {
              id: { in: messageHits.map(({ messageId }) => messageId) },
              conversation: { tenantId, ...conversationAssignmentScope(req.userRole, req.userId, req.customRole?.chatScope), contact: { tenantId } },
            },
            select: {
              id: true,
              content: true,
              createdAt: true,
              conversation: { select: { id: true, contact: { select: { id: true, name: true, phoneNumber: true } } } },
            },
          })
        : [];
      const messageById = new Map(messageRows.map((row) => [row.id, row]));

      res.json({
        success: true,
        data: {
          query: q,
          degraded,
          contacts,
          messages: messageHits.flatMap(({ messageId }) => {
            const message = messageById.get(messageId);
            return message ? [{
              messageId,
              conversationId: message.conversation.id,
              snippet: message.content.slice(0, 200),
              createdAt: message.createdAt.toISOString(),
              contact: message.conversation.contact,
            }] : [];
          }),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
