import type { NextFunction, Response } from "express";
import { extractRequestMeta, logAudit, type AuditAction } from "../services/audit.service";
import type { RequestWithAuth } from "./auth";

/**
 * Write one audit entry after a change succeeds. For routes whose service does
 * not log by itself; never put it on a route that already calls logAudit.
 * Only field names are kept, so keys and message text never reach the log.
 */
export function auditAfter(action: AuditAction, resource: string) {
  return (req: RequestWithAuth, res: Response, next: NextFunction) => {
    let createdId: string | undefined;
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      const id = (body as { data?: { id?: unknown } | null } | null)?.data?.id;
      if (typeof id === "string") createdId = id;
      return json(body);
    };
    res.once("finish", async () => {
      if (res.statusCode >= 400 || !req.userId) return;
      const fields = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? Object.keys(req.body).slice(0, 40) : [];
      try {
        await logAudit({
          tenantId: req.tenantId!, userId: req.actorUserId ?? req.userId, action, resource,
          resourceId: req.params.id ?? createdId,
          ...(fields.length ? { newValues: { changedFields: fields } } : {}),
          ...extractRequestMeta(req),
        });
      } catch (error) {
        console.error("[audit]", error instanceof Error ? error.message : "Unknown error");
      }
    });
    next();
  };
}
