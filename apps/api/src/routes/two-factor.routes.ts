import { clearTrustedDevices } from "../services/signInSecurity.service";
import { Router, Response, NextFunction } from "express";
import QRCode from "qrcode";
import { z } from "zod";
import { requireAuth, RequestWithAuth } from "../middleware/auth";
import { assertOwnCredentialMutation } from "../services/impersonation.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { sendSecurityAlert } from "../services/securityNotifications.service";
import {
  beginEnrollment,
  beginEmailEnrollment,
  confirmEnrollment,
  confirmEmailEnrollment,
  disable,
  getStatus,
  regenerateRecoveryCodes,
  sendEmailOtpForUser,
} from "../services/twoFactor.service";

// Two-Factor Authentication routes (Complete Planning PDF §28 "2FA").
// Self-service: every authenticated user manages their own TOTP. The
// secret is stored encrypted; enabling/disabling is audited.

const router = Router();
router.use(requireAuth, (req: RequestWithAuth, _res, next) => {
  try { assertOwnCredentialMutation(req); next(); } catch (error) { next(error); }
});

const tokenSchema = z.object({
  token: z.string().trim().regex(/^\d{6}$/, "A 6-digit code is required."),
});

// Disable accepts either a 6-digit primary code or a recovery code.
const codeOrRecoverySchema = z.object({
  token: z.string().trim().min(6).max(32),
});

router.get("/status", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await getStatus(req.userId!);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/enroll", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await beginEnrollment(req.userId!);
    const qrCodeDataUrl = await QRCode.toDataURL(data.otpauthUrl, { margin: 4, scale: 5 })
      .catch(() => null);
    res.set("Cache-Control", "no-store").json({ success: true, data: { ...data, qrCodeDataUrl } });
  } catch (err) {
    next(err);
  }
});

router.post("/enroll/confirm", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { token } = tokenSchema.parse(req.body);
    const data = await confirmEnrollment(req.userId!, token);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "TWO_FACTOR_ENABLED",
      resource: "User",
      resourceId: req.userId!,
      ...extractRequestMeta(req),
    });
    void sendSecurityAlert(req.userId!, "two_factor_enabled");
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// --- Email-OTP method ---------------------------------------------------

// Begin email enrollment: set EMAIL as the method and mail the first code.
router.post("/enroll/email", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await beginEmailEnrollment(req.userId!);
    res.json({ success: true, data: { sent: true } });
  } catch (err) {
    next(err);
  }
});

// Resend an email OTP (during enrollment, or to obtain a code for disable).
router.post("/email/send-code", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await sendEmailOtpForUser(req.userId!);
    res.json({ success: true, data: { sent: true } });
  } catch (err) {
    next(err);
  }
});

router.post("/enroll/email/confirm", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { token } = tokenSchema.parse(req.body);
    const data = await confirmEmailEnrollment(req.userId!, token);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "TWO_FACTOR_ENABLED",
      resource: "User",
      resourceId: req.userId!,
      ...extractRequestMeta(req),
    });
    void sendSecurityAlert(req.userId!, "two_factor_enabled");
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/disable", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { token } = codeOrRecoverySchema.parse(req.body);
    const data = await disable(req.userId!, token);
    // Trusted devices only skip two-step; with it off they must go (ADR-079).
    await clearTrustedDevices(req.userId!);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "TWO_FACTOR_DISABLED",
      resource: "User",
      resourceId: req.userId!,
      ...extractRequestMeta(req),
    });
    void sendSecurityAlert(req.userId!, "two_factor_disabled");
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Regenerate recovery codes (invalidates the prior set). Returned once.
router.post("/recovery-codes/regenerate", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const recoveryCodes = await regenerateRecoveryCodes(req.userId!);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "TWO_FACTOR_RECOVERY_REGENERATED",
      resource: "User",
      resourceId: req.userId!,
      ...extractRequestMeta(req),
    });
    void sendSecurityAlert(req.userId!, "recovery_codes_regenerated");
    res.json({ success: true, data: { recoveryCodes } });
  } catch (err) {
    next(err);
  }
});

export default router;
