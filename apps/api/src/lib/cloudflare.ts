// ============================================================================
// Cloudflare for SaaS client (T-040 — real SSL provisioning).
//
// Custom Hostnames API: we register the tenant's custom domain as a
// custom hostname on our Cloudflare zone; Cloudflare then issues and
// renews the certificate (DV via HTTP validation) automatically once the
// tenant's CNAME points at us.
//
// Zero-dep fetch wrapper, same convention as lib/razorpay.ts. When the
// env isn't configured, domain checks fall back to the passive
// certificate probe (see domain.service.ts).
//
// Configuration:
//   CLOUDFLARE_API_TOKEN — token with Zone > SSL and Certificates > Edit
//   CLOUDFLARE_ZONE_ID   — the zone custom hostnames attach to
// ============================================================================

const CF_BASE = "https://api.cloudflare.com/client/v4";

export function isCloudflareConfigured(): boolean {
  return Boolean(
    process.env.CLOUDFLARE_API_TOKEN?.trim() && process.env.CLOUDFLARE_ZONE_ID?.trim(),
  );
}

function headers(): Record<string, string> {
  return {
    Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN?.trim()}`,
    "Content-Type": "application/json",
  };
}

function zone(): string {
  return encodeURIComponent(process.env.CLOUDFLARE_ZONE_ID?.trim() ?? "");
}

export type CloudflareSslStatus =
  | "initializing"
  | "pending_validation"
  | "pending_issuance"
  | "pending_deployment"
  | "active"
  | "deleted"
  | string;

export interface CustomHostname {
  id: string;
  hostname: string;
  hostnameStatus: string;
  sslStatus: CloudflareSslStatus;
}

interface CfHostnameRow {
  id?: string;
  hostname?: string;
  status?: string;
  ssl?: { status?: string };
}

function toCustomHostname(row: CfHostnameRow): CustomHostname {
  return {
    id: row.id ?? "",
    hostname: row.hostname ?? "",
    hostnameStatus: row.status ?? "pending",
    sslStatus: row.ssl?.status ?? "initializing",
  };
}

/** Find the custom hostname for a domain; null when not registered. */
export async function getCustomHostname(
  hostname: string,
): Promise<CustomHostname | null> {
  const res = await fetch(
    `${CF_BASE}/zones/${zone()}/custom_hostnames?hostname=${encodeURIComponent(hostname)}`,
    { headers: headers(), redirect: "error", signal: AbortSignal.timeout(5_000) },
  );
  const body = (await res.json()) as {
    success?: boolean;
    result?: CfHostnameRow[];
    errors?: Array<{ message?: string }>;
  };
  if (!res.ok || body.success === false) {
    throw new Error(
      `Cloudflare list custom_hostnames failed (${res.status}): ${body.errors?.[0]?.message ?? "unknown"}`,
    );
  }
  const row = (body.result ?? []).find((r) => r.hostname === hostname);
  return row ? toCustomHostname(row) : null;
}

/** Register a custom hostname (idempotent at the caller: GET first). */
export async function createCustomHostname(
  hostname: string,
): Promise<CustomHostname> {
  const res = await fetch(`${CF_BASE}/zones/${zone()}/custom_hostnames`, {
    method: "POST",
    headers: headers(),
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
    body: JSON.stringify({
      hostname,
      ssl: {
        method: "http",
        type: "dv",
        settings: { min_tls_version: "1.2" },
      },
    }),
  });
  const body = (await res.json()) as {
    success?: boolean;
    result?: CfHostnameRow;
    errors?: Array<{ code?: number; message?: string }>;
  };
  if (!res.ok || body.success === false) {
    // 1407 / "duplicate" = already registered — surface as a fetch of
    // the existing row so callers stay idempotent.
    const duplicate = (body.errors ?? []).some((e) =>
      (e.message ?? "").toLowerCase().includes("duplicate"),
    );
    if (duplicate) {
      const existing = await getCustomHostname(hostname);
      if (existing) return existing;
    }
    throw new Error(
      `Cloudflare create custom_hostname failed (${res.status}): ${body.errors?.[0]?.message ?? "unknown"}`,
    );
  }
  if (body.result?.hostname !== hostname || !body.result.id) {
    throw new Error("Cloudflare did not confirm the requested custom hostname.");
  }
  return toCustomHostname(body.result);
}

/**
 * Ensure the hostname is registered and return hostname and SSL statuses.
 * One call from the domain checker = get-or-create + status read.
 */
export async function ensureCustomHostname(
  hostname: string,
): Promise<CustomHostname> {
  const existing = await getCustomHostname(hostname);
  if (existing) return existing;
  return createCustomHostname(hostname);
}
