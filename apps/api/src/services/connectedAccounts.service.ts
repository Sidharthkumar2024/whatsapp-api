import { prisma } from "@nexaflow/db";

// =====================================================================
// Connected (OAuth) accounts — the providers a user has linked for SSO
// (currently Google). Lets a user review + unlink them from the Security
// page. Tokens stored on OAuthAccount are NEVER returned here.
// =====================================================================

export interface SafeConnectedAccount {
  id: string;
  provider: string;
  email: string | null;
  name: string | null;
  linkedAt: string;
}

interface AccountRow {
  id: string;
  provider: string;
  email: string | null;
  name: string | null;
  createdAt: Date;
}

/** Pure: project an OAuthAccount row to a token-free DTO. Exported for tests. */
export function toSafeConnectedAccount(row: AccountRow): SafeConnectedAccount {
  return {
    id: row.id,
    provider: row.provider,
    email: row.email,
    name: row.name,
    linkedAt: row.createdAt.toISOString(),
  };
}

export async function listConnectedAccounts(userId: string): Promise<SafeConnectedAccount[]> {
  const rows = await prisma.oAuthAccount.findMany({
    where: { userId },
    select: { id: true, provider: true, email: true, name: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toSafeConnectedAccount);
}

/** Unlink one of the user's connected accounts. Returns true if one was removed. */
export async function unlinkConnectedAccount(userId: string, id: string): Promise<boolean> {
  const res = await prisma.oAuthAccount.deleteMany({ where: { id, userId } });
  return res.count > 0;
}
