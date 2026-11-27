import { isManagedResellerHostname, managedResellerDomainsEnabled } from "./resellerManagedHost";

const cloudflareApi = "https://api.cloudflare.com/client/v4";
const probePath = "/_nexaflow/managed-reseller-ready";
const tunnelHostname = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.cfargotunnel\.com$/;

function normalizeDns(value: string) {
  return value.trim().toLowerCase().replace(/\.$/, "");
}

export function managedResellerDnsConfig() {
  if (!managedResellerDomainsEnabled()) return null;
  const token = process.env.MANAGED_RESELLER_DNS_API_TOKEN?.trim();
  const zoneId = process.env.CLOUDFLARE_ZONE_ID?.trim().toLowerCase();
  const target = normalizeDns(process.env.MANAGED_RESELLER_CNAME_TARGET ?? "");
  return token && zoneId && /^[a-f0-9]{32}$/.test(zoneId) && tunnelHostname.test(target)
    ? { token, zoneId, target } : null;
}

type DnsConfig = NonNullable<ReturnType<typeof managedResellerDnsConfig>>;
type DnsRecord = { name?: string; type?: string; content?: string; proxied?: boolean };
type CloudflareResponse<Result> = { success?: boolean; result?: Result; result_info?: { total_count?: number } };

export type DnsSetupResult = "matching" | "conflict" | "unavailable";

async function request<Result>(config: DnsConfig, suffix: string, signal: AbortSignal, record?: DnsRecord & { ttl: number }) {
  const response = await fetch(`${cloudflareApi}/zones/${config.zoneId}/dns_records${suffix}`, {
    method: record ? "POST" : "GET",
    redirect: "error",
    headers: { Authorization: `Bearer ${config.token}`, ...(record ? { "Content-Type": "application/json" } : {}) },
    ...(record ? { body: JSON.stringify(record) } : {}),
    signal,
  });
  if (!response.ok) throw new Error("Cloudflare DNS request failed");
  const body = await response.json() as CloudflareResponse<Result>;
  if (body.success !== true || body.result === undefined) throw new Error("Cloudflare DNS response was invalid");
  return body;
}

export async function ensureManagedResellerDns(hostname: string, config: DnsConfig): Promise<DnsSetupResult> {
  if (!isManagedResellerHostname(hostname)) return "conflict";
  const signal = AbortSignal.timeout(12_000);
  const exact = `?name.exact=${encodeURIComponent(hostname)}&per_page=2`;
  const read = async () => {
    const { result: records, result_info: page } = await request<DnsRecord[]>(config, exact, signal);
    if (!Array.isArray(records)) throw new Error("Cloudflare DNS records were invalid");
    if ((page?.total_count ?? 0) > 1 || records.length > 1) return "conflict";
    if (!records.length) return page?.total_count ? "conflict" : "missing";
    const [record] = records;
    return record?.type === "CNAME" && record.proxied === true && typeof record.name === "string" &&
      normalizeDns(record.name) === hostname && typeof record.content === "string" &&
      normalizeDns(record.content) === config.target ? "matching" : "conflict";
  };

  try {
    const state = await read();
    if (state !== "missing") return state;
    try {
      await request<DnsRecord>(config, "", signal, { name: hostname, content: config.target, type: "CNAME", proxied: true, ttl: 1 });
    } catch {
      // Another worker may have created the exact record, or a reply may be lost.
      // Re-read the exact name; neither case gives permission to edit a record.
    }
    const after = await read();
    return after === "missing" ? "unavailable" : after;
  } catch {
    return "unavailable";
  }
}

export async function probeManagedResellerPortal(hostname: string): Promise<boolean> {
  if (!isManagedResellerHostname(hostname)) return false;
  try {
    const response = await fetch(`https://${hostname}${probePath}`, {
      method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5_000),
    });
    return response.status === 204 && response.headers.get("x-nexaflow-managed-reseller") === "ready";
  } catch {
    return false;
  }
}
