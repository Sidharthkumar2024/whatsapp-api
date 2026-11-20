/** Shared telemetry boundary for request bodies, auth, call signalling and voice preview content. */
const privateKey = /^(?:body|rawbody|requestbody|sdp|offer|answer|audio|audiobase64|transcript|reply|claimtoken|claimtokenhash|password|authorization|cookie|cookies|secret|apisecret|apikey|keysecret|webhooksecret|clientsecret|accesstoken|refreshtoken|token|credentials?)$/i;
export const SENTRY_REQUEST_DATA_POLICY = { include: { data: false, cookies: false, headers: false, ip: false, query_string: false, user: false, url: true } } as const;
export function scrubObservabilityEvent<T>(event: T): T {
  const seen = new WeakSet<object>();
  function clean(value: unknown, key = "", depth = 0): unknown {
    if (privateKey.test(key.replace(/[_-]/g,""))) return "[REDACTED]";
    if (typeof value === "string") {
      if (/v=0\r?\n[\s\S]*m=audio /.test(value) || /"(?:sdp|claimToken|keySecret|webhookSecret|accessToken|audio(?:[_-]?base64)?|transcript|reply)"\s*:/i.test(value)) return "[REDACTED]";
      if (/^https?:\/\//i.test(value)) { try { const url = new URL(value); url.search = ""; url.hash = ""; url.username = ""; url.password = ""; return url.href; } catch { return "[REDACTED]"; } }
      return value;
    }
    if (!value || typeof value !== "object") return value;
    if (depth > 20 || seen.has(value)) return "[REDACTED]";
    seen.add(value);
    if (Array.isArray(value)) return value.map(item => clean(item,"",depth+1));
    const out: Record<string,unknown> = {};
    for (const [name,item] of Object.entries(value)) out[name] = clean(item,name,depth+1);
    if (key === "request") {
      // Defense in depth even when a custom integration adds request data after RequestData.
      delete out.data; delete out.headers; delete out.cookies; delete out.query_string;
    }
    return out;
  }
  return clean(event) as T;
}
