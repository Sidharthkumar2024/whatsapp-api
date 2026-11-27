import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getAllowedWebOrigins } from "./webOrigins";
import {
  isManagedResellerHostname,
  MANAGED_RESELLER_TENANT_WHERE,
  MANAGED_RESELLER_TOKEN_PREFIX,
  managedResellerDomainsEnabled,
} from "./resellerManagedHost";
import type { CorsOptionsDelegate } from "cors";
import type { Request, RequestHandler } from "express";

const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export type CustomerWebOrigin = {
  tenantId: string;
  partnerPortal: boolean;
  asleep: boolean;
};

const requestOrigins = new WeakMap<object, CustomerWebOrigin>();

export function getCustomerWebOrigin(request: object): CustomerWebOrigin | undefined {
  return requestOrigins.get(request);
}

export function setCustomerWebOrigin(request: object, scope: CustomerWebOrigin): void {
  requestOrigins.set(request, scope);
}

function httpsOriginHostname(origin: string): string | null {
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && !url.port && url.origin === origin && HOST_RE.test(url.hostname)
      ? url.hostname : null;
  } catch {
    return null;
  }
}

export async function resolveCustomerWebOrigin(origin: string): Promise<CustomerWebOrigin | false | null> {
  const host = httpsOriginHostname(origin);
  if (!host) return null;
  const row = await prisma.domain.findUnique({
    where: { domain: host, portalType: "CUSTOMER" },
    select: {
      status: true, dnsStatus: true, sslStatus: true, partnerTenantId: true,
      tenant: { select: {
        id: true, type: true, status: true, domainAsleepSince: true,
        parentTenant: { select: { id: true, type: true, status: true, domainAsleepSince: true } },
      } },
    },
  });
  if (!row) return null;
  const { tenant } = row;
  if (row.status !== "LIVE" || row.dnsStatus !== "TXT_VERIFIED" || row.sslStatus !== "ACTIVE" || tenant.status !== "ACTIVE") {
    return false;
  }
  if (tenant.type === "WHITE_LABEL") {
    return { tenantId: tenant.id, partnerPortal: true, asleep: Boolean(tenant.domainAsleepSince) };
  }
  const parent = tenant.parentTenant;
  if (tenant.type !== "BUSINESS" || parent?.type !== "WHITE_LABEL" || parent.status !== "ACTIVE" ||
      (row.partnerTenantId && row.partnerTenantId !== parent.id)) return false;
  return { tenantId: tenant.id, partnerPortal: false, asleep: Boolean(parent.domainAsleepSince) };
}

export const CUSTOMER_PORTAL_HOST_CHECK = "/_internal/nexaflow/white-label-host";
export const MANAGED_RESELLER_READY_CHECK = "/_internal/nexaflow/managed-reseller-ready";

async function resolveManagedResellerHost(host: string, readinessProbe = false) {
  if (!managedResellerDomainsEnabled() || !isManagedResellerHostname(host)) return null;
  return prisma.domain.findUnique({
    where: {
      domain: host,
      portalType: "PARTNER",
      verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX },
      partnerTenantId: null,
      tenant: MANAGED_RESELLER_TENANT_WHERE,
      ...(readinessProbe
        ? { status: { not: "SUSPENDED" } }
        : { status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE" }),
    },
    select: { tenantId: true },
  });
}

async function resolvePortalWebOrigin(origin: string): Promise<CustomerWebOrigin | false | null> {
  const host = httpsOriginHostname(origin);
  if (host && isManagedResellerHostname(host)) {
    const reseller = await resolveManagedResellerHost(host);
    // Managed reseller addresses are platform sign-ins for the partner's own
    // staff. The broader white-label customer/signup scope does not apply.
    return reseller ? { tenantId: reseller.tenantId, partnerPortal: false, asleep: false } : false;
  }
  return resolveCustomerWebOrigin(origin);
}

/** Called by the private Tunnel listener before forwarding to the web app. */
export const verifyCustomerPortalHost: RequestHandler = async (req, res) => {
  res.set("Cache-Control", "no-store");
  // Use the actual Host, never client-supplied forwarding headers or query values.
  const host = req.get("host")?.toLowerCase();
  try {
    const scope = host && await resolvePortalWebOrigin(`https://${host}`);
    res.status(scope ? 204 : 404).end();
  } catch {
    res.status(503).end();
  }
};

/** Authorizes only the readiness path while a reserved hostname is being set up. */
export const verifyManagedResellerReadinessHost: RequestHandler = async (req, res) => {
  res.set("Cache-Control", "no-store");
  const host = req.get("host")?.toLowerCase();
  try {
    const reseller = host && await resolveManagedResellerHost(host, true);
    res.status(reseller ? 204 : 404).end();
  } catch {
    res.status(503).end();
  }
};

export async function browserOriginAccess(origin: string | undefined, staticOrigins = getAllowedWebOrigins()): Promise<
  { allowed: true; scope?: CustomerWebOrigin } | { allowed: false }
> {
  if (origin === undefined) return { allowed: true as const };
  const host = httpsOriginHostname(origin);
  if (staticOrigins.includes(origin) && !(host && isManagedResellerHostname(host))) return { allowed: true as const };
  const scope = await resolvePortalWebOrigin(origin);
  return scope ? { allowed: true as const, scope } : { allowed: false as const };
}

export function customerPortalCors(staticOrigins: string[], onRejected: (origin: string | undefined) => void): CorsOptionsDelegate<Request> {
  return (req, callback) => {
    const origin = req.headers.origin;
    void browserOriginAccess(origin, staticOrigins).then((access) => {
      if (!access.allowed) {
        onRejected(origin);
        callback(new ApiError(ErrorCodes.FORBIDDEN, 403, "This browser origin is not allowed."));
        return;
      }
      if (access.scope) setCustomerWebOrigin(req, access.scope);
      callback(null, { origin: true, credentials: true, exposedHeaders: ["Retry-After"] });
    }, (error: Error) => callback(error));
  };
}

/** A reseller portal accepts its own team and its direct customers. A customer hostname accepts just its workspace. */
export function customerOriginTenantWhere(scope: CustomerWebOrigin): Prisma.TenantWhereInput {
  if (scope.asleep) return scope.partnerPortal ? { id: scope.tenantId, status: "ACTIVE" } : { id: { in: [] } };
  return scope.partnerPortal ? { status: "ACTIVE", OR: [
    { id: scope.tenantId },
    { type: "BUSINESS", parentTenantId: scope.tenantId },
  ] } : { id: scope.tenantId, status: "ACTIVE" };
}

export async function assertCustomerOriginTenant(scope: CustomerWebOrigin | undefined, tenantId: string | null | undefined): Promise<void> {
  if (!scope) return;
  if (tenantId && !(scope.asleep && !scope.partnerPortal)) {
    if (tenantId === scope.tenantId) return;
    if (scope.partnerPortal && !scope.asleep && await prisma.tenant.findFirst({
      where: { id: tenantId, type: "BUSINESS", parentTenantId: scope.tenantId, status: "ACTIVE" }, select: { id: true },
    })) return;
  }
  throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This workspace cannot sign in on this customer portal.");
}
