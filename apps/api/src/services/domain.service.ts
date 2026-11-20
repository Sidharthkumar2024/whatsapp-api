import crypto from "node:crypto";
import dns from "node:dns/promises";
import tls from "node:tls";
import { Prisma, prisma } from "@nexaflow/db";
import {
  ApiError,
  DomainDnsStatus,
  DomainPortalType,
  DomainSslStatus,
  DomainStatus,
  ErrorCodes,
} from "@nexaflow/shared";
import {
  ensureCustomHostname,
  isCloudflareConfigured,
  type CustomHostname,
} from "../lib/cloudflare";
import { resolvePublicWebhookDestination } from "../lib/ssrfGuard";
import { assertExternallyManagedDomain } from "../lib/resellerManagedHost";

const CNAME_TARGETS: Record<DomainPortalType, string> = {
  [DomainPortalType.PARTNER]: "partner.nexaflow.ai",
  [DomainPortalType.CUSTOMER]: "cname.nexaflow.ai",
  [DomainPortalType.DEMO]: "demo.nexaflow.ai",
  [DomainPortalType.API]: "api.nexaflow.ai",
  [DomainPortalType.TRACKING]: "track.nexaflow.ai",
};

const DOMAIN_RE =
  /^(?=.{1,253}$)(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function paidWhiteLabelSetupAvailable(): boolean {
  const target = process.env.WHITELABEL_CUSTOMER_CNAME_TARGET?.trim();
  return process.env.NODE_ENV !== "production" || Boolean(
    target && DOMAIN_RE.test(normalizeDnsValue(target)) && isCloudflareConfigured(),
  );
}

export function normalizeDomain(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/\.$/, "");

  if (!DOMAIN_RE.test(cleaned)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Enter a valid domain such as app.example.com.",
    );
  }
  return cleaned;
}

export function generateVerificationToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export function buildDomainRecords(
  domain: string,
  portalType: DomainPortalType,
  verificationToken = generateVerificationToken(),
) {
  const customerTarget = process.env.WHITELABEL_CUSTOMER_CNAME_TARGET?.trim();
  const cnameValue = portalType === DomainPortalType.CUSTOMER && customerTarget
    ? normalizeDnsValue(customerTarget)
    : CNAME_TARGETS[portalType];
  if (!DOMAIN_RE.test(cnameValue) || cnameValue === domain) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The portal CNAME target is invalid. Contact platform support.");
  }
  return {
    domain,
    portalType,
    verificationToken,
    cnameHost: domain,
    cnameValue,
    txtHost: `_nexaflow_verify.${domain}`,
    txtValue: `nexaflow-verify=${verificationToken}`,
  };
}

function normalizeDnsValue(value: string): string {
  return value.trim().toLowerCase().replace(/\.$/, "");
}

async function cnameMatches(host: string, expected: string): Promise<boolean> {
  try {
    const records = await dns.resolveCname(host);
    const expectedNormalized = normalizeDnsValue(expected);
    return records.some((record) => normalizeDnsValue(record) === expectedNormalized);
  } catch {
    return false;
  }
}

async function txtMatches(host: string, expected: string): Promise<boolean> {
  try {
    const records = await dns.resolveTxt(host);
    return records
      .map((parts) => parts.join(""))
      .some((record) => record.trim() === expected);
  } catch {
    return false;
  }
}

/** Verify the exact hostname using the same trust checks a client applies. */
export async function checkSslCertificate(domain: string, cnameValue: string): Promise<DomainSslStatus> {
  const target = normalizeDnsValue(cnameValue);
  if (!DOMAIN_RE.test(domain) || !DOMAIN_RE.test(target)) return DomainSslStatus.PENDING;
  try {
    const signal = AbortSignal.timeout(5_000);
    // The CNAME check already verified the customer alias. Dial its recorded
    // platform target while verifying the customer's exact hostname over TLS.
    const destination = await resolvePublicWebhookDestination(`https://${target}`, { signal });
    signal.throwIfAborted();
    return await new Promise((resolve) => {
      const socket = tls.connect({
        host: destination.url.hostname,
        servername: domain,
        port: 443,
        lookup: destination.lookup,
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
      });
      let finished = false;
      const finish = (status: DomainSslStatus) => {
        if (finished) return;
        finished = true;
        signal.removeEventListener("abort", onAbort);
        socket.destroy();
        resolve(status);
      };
      const onAbort = () => finish(DomainSslStatus.PENDING);
      signal.addEventListener("abort", onAbort, { once: true });
      socket.once("secureConnect", () => finish(socket.authorized ? DomainSslStatus.ACTIVE : DomainSslStatus.PENDING));
      socket.once("error", onAbort);
      socket.once("close", onAbort);
    });
  } catch {
    return DomainSslStatus.PENDING;
  }
}

/** Map Cloudflare's custom-hostname SSL states onto ours. Exported for tests. */
export function mapCloudflareSslStatus(
  { hostnameStatus, sslStatus }: Pick<CustomHostname, "hostnameStatus" | "sslStatus">,
): DomainSslStatus {
  if (hostnameStatus === "active" && sslStatus === "active") return DomainSslStatus.ACTIVE;
  if (["blocked", "deleted", "moved"].includes(hostnameStatus) || ["deleted", "expired"].includes(sslStatus)) {
    return DomainSslStatus.FAILED;
  }
  return DomainSslStatus.PENDING;
}

/**
 * T-040: once DNS ownership is proven, actively provision SSL via
 * Cloudflare for SaaS (register the custom hostname; Cloudflare issues
 * + renews the DV cert). Returns the authoritative SSL status, or null
 * when Cloudflare isn't configured — the caller then uses the passive
 * certificate probe as before.
 */
async function provisionSslViaCloudflare(
  hostname: string,
): Promise<DomainSslStatus | null> {
  if (!isCloudflareConfigured()) return null;
  try {
    const ch = await ensureCustomHostname(hostname);
    return ch.hostname === hostname && ch.id ? mapCloudflareSslStatus(ch) : DomainSslStatus.PENDING;
  } catch (err) {
    console.warn(
      `[domains] Cloudflare provisioning failed for ${hostname}:`,
      (err as Error).message,
    );
    // Provisioning hiccup ≠ failed cert; keep pending so the next check
    // retries, and never flip LIVE on a guess.
    return DomainSslStatus.PENDING;
  }
}

function deriveStatus({
  cnameOk,
  txtOk,
  sslStatus,
}: {
  cnameOk: boolean;
  txtOk: boolean;
  sslStatus: DomainSslStatus;
}) {
  if (!cnameOk) {
    return {
      dnsStatus: DomainDnsStatus.PENDING,
      status: DomainStatus.PENDING_DNS,
      lastError: "CNAME record was not found yet.",
    };
  }

  if (!txtOk) {
    return {
      dnsStatus: DomainDnsStatus.CNAME_FOUND,
      status: DomainStatus.DNS_FOUND,
      lastError: "CNAME found. TXT ownership record is still missing.",
    };
  }

  if (sslStatus === DomainSslStatus.ACTIVE) {
    return {
      dnsStatus: DomainDnsStatus.TXT_VERIFIED,
      status: DomainStatus.LIVE,
      lastError: null,
    };
  }

  return {
    dnsStatus: DomainDnsStatus.TXT_VERIFIED,
    status: DomainStatus.SSL_PENDING,
    lastError: isCloudflareConfigured()
      ? sslStatus === DomainSslStatus.FAILED
        ? "DNS is verified. Check the hostname and certificate status in Cloudflare, then retry."
        : "DNS is verified. Cloudflare hostname activation and SSL must both be active. Re-check in a few minutes."
      : "DNS is verified. A trusted HTTPS certificate for this hostname is still required.",
  };
}

export async function checkDomain(domainId: string) {
  const domain = await prisma.domain.findUnique({ where: { id: domainId } });
  if (!domain) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Domain not found.");
  }
  assertExternallyManagedDomain(domain);
  if (domain.status === DomainStatus.SUSPENDED) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Suspended domains cannot be verified until reactivated.",
    );
  }

  const [cnameOk, txtOk] = await Promise.all([
    cnameMatches(domain.cnameHost, domain.cnameValue),
    txtMatches(domain.txtHost, domain.txtValue),
  ]);

  // SSL only matters once ownership is proven — and provisioning must
  // never run for unverified domains (CLAUDE.md domain rules).
  let sslStatus = DomainSslStatus.PENDING;
  if (cnameOk && txtOk) {
    sslStatus =
      (await provisionSslViaCloudflare(domain.domain)) ??
      (await checkSslCertificate(domain.domain, domain.cnameValue));
  }

  const next = deriveStatus({
    cnameOk,
    txtOk,
    sslStatus,
  });

  try {
    return await prisma.domain.update({
      where: { id: domainId, tenantId: domain.tenantId, updatedAt: domain.updatedAt },
      data: {
        dnsStatus: next.dnsStatus,
        sslStatus,
        status: next.status,
        lastError: next.lastError,
        lastCheckedAt: new Date(),
      },
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2025") throw error;
    const current = await prisma.domain.findUnique({ where: { id: domainId, tenantId: domain.tenantId } });
    if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Domain not found.");
    return current;
  }
}

export function getDomainRecordInstructions(domain: {
  cnameHost: string;
  cnameValue: string;
  txtHost: string;
  txtValue: string;
}) {
  return [
    {
      type: "CNAME",
      host: domain.cnameHost,
      value: domain.cnameValue,
      purpose: "Route this portal to NexaFlow.",
    },
    {
      type: "TXT",
      host: domain.txtHost,
      value: domain.txtValue,
      purpose: "Verify domain ownership.",
    },
  ];
}
