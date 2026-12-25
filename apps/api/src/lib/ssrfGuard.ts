import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { addAbortListener } from "node:events";
import { BlockList, isIP, type LookupFunction } from "node:net";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata.google",
]);

function isPrivateIpv4(a: number, b: number, _c: number): boolean {
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / Tailscale-like
  return false;
}

function isPrivateIpv6(parts: string): boolean {
  const p = parts.toLowerCase();
  if (p === "::1" || p === "0:0:0:0:0:0:0:1") return true;
  if (p.startsWith("fc") || p.startsWith("fd")) return true; // ULA
  if (p.startsWith("fe80")) return true; // link-local
  return false;
}

function assertIpNotPrivate(address: string): void {
  if (address.includes(":")) {
    if (isPrivateIpv6(address)) {
      throw new ApiError(
        ErrorCodes.BAD_REQUEST,
        400,
        "Webhook URL resolves to a private or link-local address.",
      );
    }
    return;
  }
  const parts = address.split(".").map((x) => Number(x));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return;
  if (isPrivateIpv4(parts[0], parts[1], parts[2])) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Webhook URL resolves to a private or link-local address.",
    );
  }
}

function parseOutboundUrl(rawUrl: string): URL {
  try {
    return new URL(rawUrl);
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Webhook URL is invalid.");
  }
}

async function lookupAddresses(hostname: string, signal?: AbortSignal): Promise<LookupAddress[]> {
  let timer: NodeJS.Timeout | undefined;
  let abortListener: ReturnType<typeof addAbortListener> | undefined;
  try {
    signal?.throwIfAborted();
    const records = await Promise.race([
      lookup(hostname, { all: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("DNS lookup timed out")), 3000);
        if (signal) abortListener = addAbortListener(signal, () => reject(signal.reason));
      }),
    ]);
    if (records.length === 0) throw new Error("No DNS addresses");
    return records;
  } catch {
    signal?.throwIfAborted();
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Webhook URL host could not be verified.");
  } finally {
    clearTimeout(timer);
    abortListener?.[Symbol.dispose]();
  }
}

/**
 * Blocks SSRF targets in flow WEBHOOK nodes (T-011): private IPs, localhost,
 * cloud metadata hosts, non-http(s) schemes.
 */
export async function assertSafeOutboundUrl(rawUrl: string): Promise<URL> {
  const parsed = parseOutboundUrl(rawUrl);
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Webhook URL must use http or https.",
    );
  }
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost")) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Webhook URL host is not allowed.");
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    assertIpNotPrivate(host);
    return parsed;
  }
  if (host.includes(":")) {
    assertIpNotPrivate(host);
    return parsed;
  }
  const records = await lookupAddresses(host);
  for (const rec of records) {
    assertIpNotPrivate(rec.address);
  }
  return parsed;
}

// Special-use and non-public ranges cannot be webhook destinations. IPv6
// transition addresses can encode an internal IPv4 destination.
const blockedIpv4 = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) {
  blockedIpv4.addSubnet(address, bits, "ipv4");
}
const globalIpv6 = new BlockList();
globalIpv6.addSubnet("2000::", 3, "ipv6");
const blockedIpv6 = new BlockList();
for (const [address, bits] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20],
] as const) {
  blockedIpv6.addSubnet(address, bits, "ipv6");
}

// Networks without IPv4 (many mobile hotspots) make up a NAT64 address beside the real
// one. It is never used; the site's own addresses are still checked one by one.
const nat64 = new BlockList();
nat64.addSubnet("64:ff9b::", 96, "ipv6");
function withoutNat64(records: LookupAddress[]): LookupAddress[] {
  const own = records.filter((record) => record.family !== 6 || !nat64.check(record.address, "ipv6"));
  return own.length ? own : records;
}

function isPublicAddress({ address, family }: LookupAddress): boolean {
  if (isIP(address) !== family) return false;
  if (family === 4) return !blockedIpv4.check(address, "ipv4");
  return family === 6 && globalIpv6.check(address, "ipv6") && !blockedIpv6.check(address, "ipv6");
}

/** Resolve a public destination once and pin that answer for its socket. */
export async function resolvePublicWebhookDestination(
  rawUrl: string,
  { allowHttp = false, signal }: { allowHttp?: boolean; signal?: AbortSignal } = {},
): Promise<{ url: URL; lookup: LookupFunction }> {
  const url = parseOutboundUrl(rawUrl);
  if ((url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) || url.username || url.password) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Webhook URL must use ${allowHttp ? "HTTP or HTTPS" : "HTTPS"} without embedded credentials.`);
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const normalizedHostname = hostname.toLowerCase().replace(/\.$/, "");
  if (BLOCKED_HOSTNAMES.has(normalizedHostname) || normalizedHostname.endsWith(".localhost")) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Webhook URL host is not allowed.");
  }

  const family = isIP(hostname);
  const records = family ? [{ address: hostname, family }] : withoutNat64(await lookupAddresses(hostname, signal));
  if (!records.every(isPublicAddress)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Webhook URL must resolve only to public IP addresses.");
  }

  return {
    url,
    lookup: (host, options, done) => {
      const family = options.family === "IPv4" ? 4 : options.family === "IPv6" ? 6 : options.family;
      const addresses = family ? records.filter((record) => record.family === family) : records;
      const first = addresses[0];
      if (host !== hostname || !first) {
        done(new Error("No verified address for webhook destination."), "");
      } else if (options.all) {
        done(null, addresses);
      } else {
        done(null, first.address, first.family);
      }
    },
  };
}
