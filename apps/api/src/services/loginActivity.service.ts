import { prisma } from "@nexaflow/db";

// =====================================================================
// Per-user "recent sign-in activity" — surfaces the user's own auth audit
// events (sign-ins, failures, sign-outs) on the Security page so they can
// spot unfamiliar access. Read-only projection of AuditLog; scoped to the
// requesting user (never another user's rows).
// =====================================================================

const LOGIN_ACTIONS = ["LOGIN", "LOGIN_FAILED", "LOGIN_THROTTLED", "LOGOUT"];
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

export interface SafeLoginActivity {
  id: string;
  action: string;
  ipAddress: string | null;
  userAgent: string | null;
  at: string;
}

interface ActivityRow {
  id: string;
  action: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

/** Pure: project an AuditLog row to a token-free activity DTO. Exported for tests. */
export function toSafeLoginActivity(row: ActivityRow): SafeLoginActivity {
  return {
    id: row.id,
    action: row.action,
    ipAddress: row.ipAddress,
    userAgent: row.userAgent,
    at: row.createdAt.toISOString(),
  };
}

/** Clamp a caller-supplied limit into [1, MAX_LIMIT]. Pure; exported for tests. */
export function clampLimit(limit: number | undefined): number {
  if (!Number.isFinite(limit) || !limit) return DEFAULT_LIMIT;
  return Math.min(Math.max(Math.floor(limit as number), 1), MAX_LIMIT);
}

export async function listLoginActivity(
  userId: string,
  limit?: number,
): Promise<SafeLoginActivity[]> {
  const rows = await prisma.auditLog.findMany({
    where: { userId, action: { in: LOGIN_ACTIONS } },
    select: {
      id: true,
      action: true,
      ipAddress: true,
      userAgent: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: clampLimit(limit),
  });
  return rows.map(toSafeLoginActivity);
}
