// ============================================================================
// Elasticsearch HTTP client (T-112).
//
// Mirrors lib/razorpay.ts / lib/stripe.ts — a zero-dep fetch wrapper for
// the handful of endpoints we use (bulk index, search, index management).
// The official @elastic/elasticsearch client is a large dependency for
// four REST calls.
//
// Availability is memoized with a cooldown: when ES is down we skip it
// for a while instead of paying a timeout on every search — callers fall
// back to Prisma `contains` (degraded relevance > broken search).
// ============================================================================

const ES_URL = () => process.env.ELASTICSEARCH_URL ?? "http://localhost:9200";
const PING_TIMEOUT_MS = 1500;
const DOWN_COOLDOWN_MS = 60_000;

export const ES_INDICES = {
  contacts: "nexaflow-contacts",
  messages: "nexaflow-messages",
} as const;

let downUntil = 0;

export function markEsDown(): void {
  downUntil = Date.now() + DOWN_COOLDOWN_MS;
}

export async function esAvailable(): Promise<boolean> {
  if (Date.now() < downUntil) return false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
    const res = await fetch(`${ES_URL()}/_cluster/health`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return true;
  } catch {
    markEsDown();
    return false;
  }
}

/** Idempotent index bootstrap: keyword tenant filter + text fields. */
export async function ensureIndices(): Promise<void> {
  const mappings: Record<string, unknown> = {
    [ES_INDICES.contacts]: {
      properties: {
        tenantId: { type: "keyword" },
        name: { type: "text" },
        phoneNumber: { type: "text" },
        email: { type: "text" },
        tags: { type: "keyword" },
        updatedAt: { type: "date" },
      },
    },
    [ES_INDICES.messages]: {
      properties: {
        tenantId: { type: "keyword" },
        conversationId: { type: "keyword" },
        contactId: { type: "keyword" },
        content: { type: "text" },
        direction: { type: "keyword" },
        createdAt: { type: "date" },
      },
    },
  };
  for (const [index, properties] of Object.entries(mappings)) {
    const head = await fetch(`${ES_URL()}/${index}`, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
    if (head.status === 404) {
      await fetch(`${ES_URL()}/${index}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mappings: properties }), signal: AbortSignal.timeout(20_000) });
    }
  }
}

/** Bulk upsert. Docs must carry an `id`; failures mark ES down. */
export async function esBulkIndex(
  index: string,
  docs: Array<{ id: string } & Record<string, unknown>>,
): Promise<number> {
  if (docs.length === 0) return 0;
  const body =
    docs
      .map(({ id, ...doc }) =>
        [
          JSON.stringify({ index: { _index: index, _id: id } }),
          JSON.stringify(doc),
        ].join("\n"),
      )
      .join("\n") + "\n";
  const res = await fetch(`${ES_URL()}/_bulk`, {
    method: "POST",
    headers: { "Content-Type": "application/x-ndjson" },
    body, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    markEsDown();
    throw new Error(`ES bulk failed (${res.status})`);
  }
  const parsed = (await res.json()) as { errors?: boolean; items?: unknown[] };
  return parsed.items?.length ?? docs.length;
}

export interface EsHit {
  _id: string;
  _score: number;
  _source: Record<string, unknown>;
}

export async function esSearch(
  index: string,
  query: Record<string, unknown>,
): Promise<{ hits: EsHit[]; total: number }> {
  const res = await fetch(`${ES_URL()}/${index}/_search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(query), signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    markEsDown();
    throw new Error(`ES search failed (${res.status})`);
  }
  const body = (await res.json()) as {
    hits?: { total?: { value?: number }; hits?: EsHit[] };
  };
  return {
    hits: body.hits?.hits ?? [],
    total: body.hits?.total?.value ?? 0,
  };
}
