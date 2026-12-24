// Scheduled portal announcements (ADR-131): Super Admin writes, everyone signed in reads.

import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { UserRole } from "@nexaflow/shared";
import { requireAuth, type RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  ANNOUNCEMENT_AUDIENCES, ANNOUNCEMENT_TONES, createAnnouncement, currentAnnouncements, deleteAnnouncement, listAnnouncements, updateAnnouncement,
} from "../services/platformAnnouncement.service";

const inputSchema = z.object({
  title: z.string().trim().min(3).max(120), body: z.string().trim().min(3).max(600),
  audience: z.enum(ANNOUNCEMENT_AUDIENCES), tone: z.enum(ANNOUNCEMENT_TONES).default("INFO"),
  startsAt: z.coerce.date().nullable().default(null), endsAt: z.coerce.date().nullable().default(null),
}).strict();

type Handler = (req: RequestWithAuth) => Promise<unknown>;
const send = (handler: Handler, status = 200) => async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.status(status).json({ success: true, data: await handler(req) });
  } catch (err) {
    next(err);
  }
};
const audit = (req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", resourceId: string, oldValues: unknown, newValues: unknown) =>
  logAudit({ tenantId: req.tenantId ?? null, userId: req.userId!, action, resource: "PlatformAnnouncement", resourceId, oldValues, newValues, ...extractRequestMeta(req) });

/** Mounted at /api/v1/announcements. */
export const announcementsRoutes = Router();
announcementsRoutes.get("/", requireAuth, send(async (req) => req.tenantId ? currentAnnouncements(req.tenantId, req.userRole!) : []));

/** Mounted at /api/v1/admin/announcements. */
export const adminAnnouncementsRoutes = Router();
adminAnnouncementsRoutes.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));
adminAnnouncementsRoutes.get("/", send(() => listAnnouncements()));
adminAnnouncementsRoutes.post("/", send(async (req) => {
  const row = await createAnnouncement(inputSchema.parse(req.body), req.userId!);
  await audit(req, "CREATE", row.id, null, row);
  return row;
}, 201));
adminAnnouncementsRoutes.put("/:id", send(async (req) => {
  const { before, after } = await updateAnnouncement(req.params.id, inputSchema.parse(req.body));
  await audit(req, "UPDATE", after.id, before, after);
  return after;
}));
adminAnnouncementsRoutes.delete("/:id", send(async (req) => {
  const before = await deleteAnnouncement(req.params.id);
  await audit(req, "DELETE", before.id, before, null);
  return { id: before.id };
}));
