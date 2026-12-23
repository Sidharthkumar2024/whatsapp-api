// ============================================================================
// SuperAdmin "Email / SMTP — Platform Configuration". GET returns the safe
// config (no raw password); PUT upserts it; POST /test sends a validation
// email through the saved creds. The password is encrypted by the service;
// only enable/hasPassword flags are audited. SUPER_ADMIN only.
// ============================================================================

import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import {
  getSafeSmtpConfig,
  saveSmtpConfig,
  sendTestEmail,
} from "../services/smtpConfig.service";
import { logAudit, extractRequestMeta } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireRole(UserRole.SUPER_ADMIN));

const saveSchema = z.object({
  host: z.string().trim().max(255).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  secure: z.boolean().optional(),
  username: z.string().trim().max(255).optional(),
  password: z.string().max(500).optional(),
  fromEmail: z.string().trim().max(255).optional(),
  fromName: z.string().trim().max(120).optional(),
  otpSubject: z.string().trim().max(200).optional(),
  otpTemplate: z.string().max(5000).optional(),
  enabled: z.boolean().optional(),
});

const testSchema = z.object({ to: z.string().trim().email() });

router.get("/", async (_req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getSafeSmtpConfig() });
  } catch (err) {
    next(err);
  }
});

router.put("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = saveSchema.parse(req.body ?? {});
    const config = await saveSmtpConfig(body, req.userId);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "SmtpConfig",
      resourceId: "default",
      // Never log the password — only the toggle + whether a password is set.
      newValues: {
        enabled: config.enabled,
        hasPassword: config.hasPassword,
        host: config.host,
      },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: config });
  } catch (err) {
    next(err);
  }
});

router.post("/test", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { to } = testSchema.parse(req.body ?? {});
    try {
      await sendTestEmail(to);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Unknown error";
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `The test email could not be sent. Check the host, port and sign-in details. (${reason})`);
    }
    res.json({ success: true, data: { sent: true, to } });
  } catch (err) {
    next(err);
  }
});

export default router;
