import { createHash } from "node:crypto";
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, DomainDnsStatus, DomainPortalType, DomainSslStatus, DomainStatus, ErrorCodes, NEXADLY_ORIGINS } from "@nexaflow/shared";
import { ensureManagedResellerDns, managedResellerDnsConfig, probeManagedResellerPortal } from "../lib/managedResellerDns";
import {
  isManagedResellerHostname, managedResellerDomainsEnabled, MANAGED_RESELLER_TENANT_WHERE,
  MANAGED_RESELLER_TOKEN_PREFIX, RESELLER_HOST_PREFIX, RESELLER_HOST_SUFFIX,
} from "../lib/resellerManagedHost";
import { loginWebOrigin, splitBrowserNamespace } from "../lib/webOrigins";
import { type AuditInput, logAudit } from "./audit.service";
import { buildDomainRecords, generateVerificationToken } from "./domain.service";

export type ManagedResellerSubdomain = {
  hostname: string | null;
  status: "NOT_ELIGIBLE" | "UNAVAILABLE" | "NOT_RESERVED" | "PENDING_INFRASTRUCTURE" | "PROVISIONING" | "ACTIVE";
  loginUrl: string;
};

type NamespaceStore = Pick<Prisma.TransactionClient, "tenant" | "domain">;
type ReservationActor = Pick<AuditInput, "userId" | "ipAddress" | "userAgent">;

function result(status: ManagedResellerSubdomain["status"], hostname: string | null = null): ManagedResellerSubdomain {
  return { hostname, status, loginUrl: `${status === "ACTIVE" ? `https://${hostname}` : loginWebOrigin()}/login` };
}

function slugFor(name: string): string {
  const maxLength = 63 - RESELLER_HOST_PREFIX.length - 11;
  return name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, maxLength).replace(/-+$/g, "") || "partner";
}

function candidateHost(slug: string, tenantId: string, attempt: number): string {
  const suffix = attempt === 0 ? "" : `-${createHash("sha256").update(`${tenantId}:${attempt}`).digest("hex").slice(0, 10)}`;
  return `${RESELLER_HOST_PREFIX}${slug}${suffix}${RESELLER_HOST_SUFFIX}`;
}

async function lookup(db: NamespaceStore, tenantId: string) {
  const reseller = await db.tenant.findFirst({
    where: { id: tenantId, ...MANAGED_RESELLER_TENANT_WHERE },
    select: { name: true },
  });
  if (!reseller) return { state: result("NOT_ELIGIBLE") };
  if (splitBrowserNamespace() !== "nexadly") return { state: result("UNAVAILABLE") };

  const saved = await db.domain.findFirst({
    where: {
      tenantId,
      partnerTenantId: null,
      portalType: DomainPortalType.PARTNER,
      verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX },
      domain: { startsWith: RESELLER_HOST_PREFIX, endsWith: RESELLER_HOST_SUFFIX },
    },
    select: { domain: true, status: true, dnsStatus: true, sslStatus: true },
    orderBy: { createdAt: "asc" },
  });
  if (!saved) return { state: result("NOT_RESERVED"), name: reseller.name };
  if (!isManagedResellerHostname(saved.domain)) return { state: result("UNAVAILABLE") };
  const verified = saved.status === DomainStatus.LIVE && saved.dnsStatus === DomainDnsStatus.TXT_VERIFIED &&
    saved.sslStatus === DomainSslStatus.ACTIVE;
  const status = managedResellerDomainsEnabled()
    ? verified ? "ACTIVE" : "PROVISIONING"
    : "PENDING_INFRASTRUCTURE";
  return { state: result(status, saved.domain) };
}

export async function getManagedResellerSubdomain(tenantId: string): Promise<ManagedResellerSubdomain> {
  return (await lookup(prisma, tenantId)).state;
}

/** Approvals can reserve inside their existing workspace transaction. No DNS writes occur here. */
export async function reserveManagedResellerSubdomainInTransaction(
  tx: Pick<Prisma.TransactionClient, "tenant" | "domain" | "auditLog">,
  tenantId: string,
  actor: ReservationActor,
): Promise<ManagedResellerSubdomain> {
  const { state, name } = await lookup(tx, tenantId);
  if (name === undefined) return state;

  const slug = slugFor(name);
  const config = managedResellerDnsConfig();
  const target = config?.target ?? new URL(NEXADLY_ORIGINS.whatsapp).hostname;
  for (let attempt = 0; attempt < 5; attempt++) {
    const hostname = candidateHost(slug, tenantId, attempt);
    const created = await tx.domain.createMany({
      data: {
        tenantId,
        ...buildDomainRecords(hostname, DomainPortalType.PARTNER, `${MANAGED_RESELLER_TOKEN_PREFIX}${generateVerificationToken()}`),
        cnameValue: target,
        status: DomainStatus.PENDING_DNS,
      },
      skipDuplicates: true,
    });
    if (created.count === 0) continue;

    const reserved = result(managedResellerDomainsEnabled() ? "PROVISIONING" : "PENDING_INFRASTRUCTURE", hostname);
    await logAudit({
      ...actor,
      tenantId,
      action: "CREATE",
      resource: "ManagedResellerSubdomain",
      resourceId: hostname,
      newValues: { hostname, status: reserved.status },
    }, tx);
    return reserved;
  }
  return result("UNAVAILABLE");
}

export async function reserveManagedResellerSubdomain(tenantId: string, actor: ReservationActor): Promise<ManagedResellerSubdomain> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const managed = await reserveManagedResellerSubdomainInTransaction(tx, tenantId, actor);
        if (managed.status === "NOT_ELIGIBLE") {
          throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active reseller tier is required to reserve a managed subdomain.");
        }
        return managed;
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (attempt >= 3 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") throw error;
    }
  }
}

const retryIntervalMs = 5 * 60_000;
const retryBatchSize = 10;

/** The DNS token is used only by the scheduled worker, never by a partner request. */
export async function retryPendingManagedResellerDomains(now = new Date()) {
  const summary = { checked: 0, live: 0, failed: 0 };
  const config = managedResellerDnsConfig();
  if (!config) return summary;

  const eligible: Prisma.DomainWhereInput = {
    partnerTenantId: null,
    portalType: DomainPortalType.PARTNER,
    verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX },
    domain: { startsWith: RESELLER_HOST_PREFIX, endsWith: RESELLER_HOST_SUFFIX },
    tenant: MANAGED_RESELLER_TENANT_WHERE,
    status: { not: DomainStatus.SUSPENDED },
    NOT: { AND: [{ status: DomainStatus.LIVE }, { dnsStatus: DomainDnsStatus.TXT_VERIFIED }, { sslStatus: DomainSslStatus.ACTIVE }] },
  };
  const due: Prisma.DomainWhereInput = {
    ...eligible,
    OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lte: new Date(now.getTime() - retryIntervalMs) } }],
  };
  const candidates = await prisma.domain.findMany({
    where: due,
    select: { id: true, tenantId: true, domain: true, updatedAt: true, status: true, lastError: true },
    orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }, { id: "asc" }],
    take: retryBatchSize,
  });

  for (const row of candidates) {
    const scoped = { id: row.id, tenantId: row.tenantId, domain: row.domain };
    try {
      const claim = await prisma.domain.updateMany({
        where: { ...due, ...scoped, updatedAt: row.updatedAt }, data: { lastCheckedAt: now },
      });
      if (!claim.count) continue;
      summary.checked += 1;

      const dns = await ensureManagedResellerDns(row.domain, config);
      const ready = dns === "matching" && await probeManagedResellerPortal(row.domain);
      const lastError = ready ? null : dns === "conflict"
        ? "An existing DNS record conflicts with the managed reseller address. Contact platform support."
        : dns === "unavailable" ? "Cloudflare could not confirm the managed DNS record. Setup will retry."
          : "Waiting for the managed reseller portal to pass HTTPS checks.";
      const status = ready ? DomainStatus.LIVE : dns === "matching" ? DomainStatus.SSL_PENDING : DomainStatus.PENDING_DNS;
      const changed = await prisma.$transaction(async tx => {
        const updated = await tx.domain.updateMany({
          where: { ...eligible, ...scoped, lastCheckedAt: now },
          data: {
            status, lastError,
            ...(dns === "matching" ? { cnameValue: config.target } : {}),
            dnsStatus: ready ? DomainDnsStatus.TXT_VERIFIED : dns === "matching" ? DomainDnsStatus.CNAME_FOUND : DomainDnsStatus.PENDING,
            sslStatus: ready ? DomainSslStatus.ACTIVE : DomainSslStatus.PENDING,
          },
        });
        if (updated.count && (ready || row.status !== status || row.lastError !== lastError)) {
          const reservation = await tx.auditLog.findFirst({
            where: { tenantId: row.tenantId, resource: "ManagedResellerSubdomain", action: "CREATE", resourceId: row.domain },
            select: { userId: true }, orderBy: { createdAt: "desc" },
          });
          if (reservation) await logAudit({
            tenantId: row.tenantId, userId: reservation.userId, action: "UPDATE", resource: "ManagedResellerSubdomain",
            resourceId: row.id, newValues: { automated: true, hostname: row.domain, status, lastError },
          }, tx);
        }
        return updated.count > 0;
      });
      if (changed && ready) summary.live += 1;
      if (changed && dns !== "matching") summary.failed += 1;
    } catch (error) {
      summary.failed += 1;
      console.warn(`[managed-reseller] setup retry failed for ${row.id}:`, error instanceof Error ? error.name : "UnknownError");
    }
  }
  return summary;
}
