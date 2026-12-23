import { type Prisma, type IntegrationProvider } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { assertPlanChannelEnabled, assertPlanIntegrationAllowed, lockPlanConnectionTenant } from "./planEntitlements.service";
import { getConnectorCatalog } from "./integrationCatalog";

type NativeConnection = { store: "INSTAGRAM" | "SOCIAL"; id?: string; accountId?: string | null };
const key = (store: string, id: string, accountId: string | null | undefined) => accountId?.trim() || `${store}:${id}`;
const atCapacity = () => new ApiError(ErrorCodes.FORBIDDEN, 403, "This plan's active connection limit has been reached. Disconnect another account or contact support about your plan.");

/** The connection write must use this same transaction; native views share IDs. */
export async function assertNativeConnectionCapacity(db: Prisma.TransactionClient, tenantId: string, channel: "INSTAGRAM" | "FACEBOOK", candidate: NativeConnection) {
  await lockPlanConnectionTenant(db, tenantId);
  const policy = await assertPlanChannelEnabled(tenantId, channel, db);
  const limit = policy && "connectionLimit" in policy ? policy.connectionLimit : null;
  if (typeof limit !== "number") return;
  const social = await db.socialAccount.findMany({ where: { tenantId, platform: channel, status: "CONNECTED" }, select: { id: true, externalId: true } });
  const instagram = channel === "INSTAGRAM" ? await db.instagramAccount.findMany({ where: { tenantId, connected: true }, select: { id: true, igUserId: true } }) : [];
  const rows = [...social.map(row => ({ store: "SOCIAL", id: row.id, accountId: row.externalId })), ...instagram.map(row => ({ store: "INSTAGRAM", id: row.id, accountId: row.igUserId }))];
  const own = rows.find(row => row.store === candidate.store && row.id === candidate.id);
  const candidateKey = key(candidate.store, candidate.id ?? "new", candidate.accountId);
  // Refreshing an already active identity is not another connection, even if
  // an administrator lowered the cap after that account was connected.
  if (own && key(own.store, own.id, own.accountId) === candidateKey) return;
  // A second saved view of an identity must not reactivate under an explicit
  // zero cap. Only the already-active row above may refresh its credentials.
  if (limit === 0) throw atCapacity();
  const others = new Set(rows.filter(row => row !== own).map(row => key(row.store, row.id, row.accountId)));
  if (!others.has(candidateKey) && others.size >= limit) throw atCapacity();
}

/** ERROR remains an active/recoverable integration; DISABLED is the release. */
export async function assertIntegrationConnectionCapacity(db: Prisma.TransactionClient, tenantId: string, provider: string, existingId?: string) {
  const providers = getConnectorCatalog().map(connector => connector.provider as IntegrationProvider);
  if (!providers.includes(provider as IntegrationProvider)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Use this connector's dedicated setup workflow.");
  await lockPlanConnectionTenant(db, tenantId);
  const policy = await assertPlanIntegrationAllowed(tenantId, provider, db);
  if (policy?.connectionLimit == null) return;
  const existing = existingId ? await db.integration.findFirst({ where: { id: existingId, tenantId, provider: provider as never }, select: { status: true } }) : null;
  if (existing && existing.status !== "DISABLED") return;
  const count = await db.integration.count({ where: { tenantId, provider: { in: providers }, status: { not: "DISABLED" } } });
  if (count >= policy.connectionLimit) throw atCapacity();
}
