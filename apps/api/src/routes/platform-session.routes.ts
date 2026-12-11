import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, TenantStatus, UserRole, UserStatus } from "@nexaflow/shared";
import { requireAuth, type RequestWithAuth } from "../middleware/auth";
import { isRefreshTokenActive } from "../lib/redis";
import { disconnectPlatformSession } from "../lib/realtime";
import { getSplitWebOrigins } from "../lib/webOrigins";
import { authService } from "../services/auth.service";
import { PLATFORM_SESSION_TTL, createPlatformSession, endPlatformSession, platformSessionCookieName, platformSessionId, platformSessionRoleTtl, readPlatformSession } from "../services/platformSession.service";

const router = Router();
const cookieOptions = { secure: true, httpOnly: true, sameSite: "strict" as const, path: "/" };
const unavailable = () => new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Your browser session expired. Please sign in again.");

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  res.vary("Origin");
  const origins = getSplitWebOrigins();
  if (!origins || req.hostname !== new URL(origins.api).hostname ||
      ![origins.login, origins.whatsapp, origins.inbox, origins.partner].includes(req.get("Origin") ?? "")) {
    return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Browser session origin is not allowed."));
  }
  next();
});

router.post("/establish", requireAuth, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (req.get("Origin") !== getSplitWebOrigins()?.login || req.impersonating || !req.userId || !req.userRole) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Sign in from the platform login page.");
    }
    const { refreshToken } = z.object({ refreshToken: z.string().min(1).max(2048) }).parse(req.body);
    const refresh = authService.verifyRefreshToken(refreshToken);
    const authSessionVersion = refresh.authSessionVersion ?? 0;
    const sessionStartedAt = refresh.ss ?? refresh.iat * 1000;
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { role: true, tenantId: true, customRole: { select: { tenantId: true, sessionHours: true } } },
    });
    const ttl = Math.min(PLATFORM_SESSION_TTL, (refresh.exp ?? 0) - Math.floor(Date.now() / 1000),
      user ? platformSessionRoleTtl(user, sessionStartedAt) : 0);
    if (refresh.userId !== req.userId || authSessionVersion !== req.authSessionVersion ||
        ttl < 1 || !await isRefreshTokenActive(refresh.jti)) throw unavailable();

    const oldId = platformSessionId(req.headers.cookie);
    if (oldId) {
      await endPlatformSession(oldId, refresh.jti);
      disconnectPlatformSession(oldId);
    }
    const session = await createPlatformSession(req.userId, refresh.jti, ttl, authSessionVersion, sessionStartedAt);
    res.cookie(platformSessionCookieName(), session.secret, { ...cookieOptions, maxAge: ttl * 1000 });
    res.json({ success: true, data: { accessToken: authService.generateAccessToken(req.userId, req.userRole, req.tenantId, session.id, authSessionVersion) } });
  } catch (err) {
    next(err);
  }
});

router.post("/access", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = platformSessionId(req.headers.cookie);
    const session = id ? await readPlatformSession(id) : null;
    if (!id || !session || !await isRefreshTokenActive(session.refreshId)) throw unavailable();
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { role: true, status: true, tenantId: true, authSessionVersion: true, tenant: { select: { status: true } },
        customRole: { select: { tenantId: true, sessionHours: true } } },
    });
    if (user?.status !== UserStatus.ACTIVE || (user.tenantId && user.tenant?.status !== TenantStatus.ACTIVE)) throw unavailable();
    const authSessionVersion = session.authSessionVersion ?? 0;
    if (authSessionVersion !== (user.authSessionVersion ?? 0)) throw unavailable();
    if (platformSessionRoleTtl(user, session.sessionStartedAt) < 1) throw unavailable();
    const accessToken = authService.generateAccessToken(session.userId, user.role as UserRole, user.tenantId ?? undefined, id, authSessionVersion);
    res.json({ success: true, data: { accessToken } });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = platformSessionId(req.headers.cookie);
    if (id) {
      await endPlatformSession(id);
      disconnectPlatformSession(id);
    }
    // Revocation invalidates the captured cookie. A delayed Set-Cookie deletion
    // could instead erase a replacement session established by another request.
    res.json({ success: true, data: { loggedOut: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
