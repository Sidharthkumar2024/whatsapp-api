import { createHash } from "node:crypto";
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, DomainPortalType, DomainStatus, ErrorCodes, NEXADLY_ORIGINS } from "@nexaflow/shared";
import { MANAGED_RESELLER_TOKEN_PREFIX, RESELLER_HOST_PREFIX, RESELLER_HOST_SUFFIX } from "../lib/resellerManagedHost";
import { loginWebOrigin, splitBrowserNamespace } from "../lib/webOrigins";
import { type AuditInput, logAudit } from "./audit.service";
import { buildDomainRecords, generateVerificationToken } from "./domain.service";

export type ManagedResellerSubdomain = {
  hostname: string | null;
  status: "NOT_ELIGIBLE" | "UNAVAILABLE" | "NOT_RESERVED" | "PENDING_INFRASTRUCTURE";
  loginUrl: string;
};

type NamespaceStore = Pick<Prisma.TransactionClient, "tenant" | "domain">;
type ReservationActor = Pick<AuditInput, "userId" | "ipAddress" | "userAgent">;

function result(status: ManagedResellerSubdomain["status"], hostname: string | null = null): ManagedResellerSubdomain {
  return { hostname, status, loginUrl: `${loginWebOrigin()}/login` };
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
    where: {
      id: tenantId,
      type: "WHITE_LABEL",
      status: "ACTIVE",
      partnerModel: "RESELLER",
      partnerTier: { is: { code: "RESELLER", isActive: true, whiteLabel: false } },
    },
    select: { name: true },
  });
  if (!reseller) return { state: result("NOT_ELIGIBLE") };
  if (splitBrowserNamespace() !== "nexadly") return { state: result("UNAVAILABLE") };

  const saved = await db.domain.findFirst({
    where: {
      tenantId,
      portalType: DomainPortalType.PARTNER,
      verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX },
      domain: { startsWith: RESELLER_HOST_PREFIX, endsWith: RESELLER_HOST_SUFFIX },
    },
    select: { domain: true },
    orderBy: { createdAt: "asc" },
  });
  return saved ? { state: result("PENDING_INFRASTRUCTURE", saved.domain) }
    : { state: result("NOT_RESERVED"), name: reseller.name };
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
  const target = new URL(NEXADLY_ORIGINS.whatsapp).hostname;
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

    const reserved = result("PENDING_INFRASTRUCTURE", hostname);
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
