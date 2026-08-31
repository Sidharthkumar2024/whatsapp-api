import { prisma, WhatsAppProviderKey } from "@nexaflow/db";

// ----------------------------------------------------------------------------
// Provider smart-selection — circuit breaker (PRD-v2 §8, Sprint 2 "Slice 2").
//
// Slice 1 (`providerRouter.service.ts`) records a `ProviderHealthSample` after
// every outbound send. This is the consumer the original Slice-1 comment
// promised: it reads those samples to decide whether a tenant's primary
// provider is currently healthy enough to keep using, or whether the factory
// should route to the configured fallback until it recovers.
//
// Design constraints (this touches the hot send path for every tenant):
//   • OPT-IN. The circuit is only consulted when a ProviderRoute has a
//     `fallbackProviderKey`. No fallback configured → this service is never
//     called → zero behaviour change for existing tenants.
//   • FAIL-SAFE. Any error (DB hiccup, bad data) resolves to "closed"
//     (primary healthy) so a telemetry problem can never *cause* a failover.
//   • CHEAP. The verdict is cached in-process with a short TTL, so the common
//     case is a Map lookup, not a query. Each replica computing its own
//     verdict is fine — a stale "closed" just means one more attempt on the
//     primary, which self-corrects on the next sample; a stale "open" costs
//     at most one TTL of extra fallback traffic.
//
// Recovery is time-decay based: the evaluation window is short (minutes), so
// once the primary stops accumulating failures the window empties and the
// circuit closes on its own. "No recent samples" is treated as healthy — we
// bias toward the operator's configured primary.
// ----------------------------------------------------------------------------

function intEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

function floatEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 && raw <= 1 ? raw : fallback;
}

/** Rolling window over which failures are counted. Short so recovery is fast. */
function windowMinutes(): number {
  return intEnv("PROVIDER_CIRCUIT_WINDOW_MINUTES", 15);
}
/** Below this many samples in the window, we never trip — too little signal. */
function minSamples(): number {
  return intEnv("PROVIDER_CIRCUIT_MIN_SAMPLES", 10);
}
/** Failure rate (0-1) at/above which the circuit opens. */
function failureThreshold(): number {
  return floatEnv("PROVIDER_CIRCUIT_FAILURE_THRESHOLD", 0.5);
}
/** How long a computed verdict is trusted before recomputation. */
function cacheTtlMs(): number {
  return intEnv("PROVIDER_CIRCUIT_CACHE_TTL_MS", 30_000);
}

export type CircuitState = "open" | "closed";

export interface CircuitInput {
  totalSamples: number;
  failureRate: number; // 0-1
}

/**
 * Pure decision core — unit-testable in isolation, no I/O.
 *
 * Opens (primary considered unhealthy → use fallback) only when BOTH:
 *   • there is enough signal (totalSamples ≥ min), AND
 *   • the failure rate is at or above the threshold.
 *
 * Boundary is inclusive on the threshold (a run at exactly the threshold is
 * bad enough to trip) but exclusive on min-samples (need strictly enough
 * signal). Anything else stays closed — we bias toward the configured primary.
 */
export function classifyCircuit(
  input: CircuitInput,
  opts: { minSamples: number; failureThreshold: number },
): CircuitState {
  if (!Number.isFinite(input.totalSamples) || input.totalSamples < opts.minSamples) {
    return "closed";
  }
  if (!Number.isFinite(input.failureRate)) return "closed";
  return input.failureRate >= opts.failureThreshold ? "open" : "closed";
}

interface CacheEntry {
  snapshot: ProviderCircuitSnapshot;
  at: number;
}
// keyed by `${tenantId}:${providerKey}`
const verdictCache = new Map<string, CacheEntry>();

function cacheKey(tenantId: string, providerKey: WhatsAppProviderKey): string {
  return `${tenantId}:${providerKey}`;
}

/**
 * Is the tenant's primary provider currently tripped (unhealthy)? Consulted by
 * the factory only when a fallback is configured. Fail-safe: returns false
 * (closed / use primary) on any error.
 *
 * `now` is injectable for tests; production passes nothing and uses the clock.
 */
export interface ProviderCircuitSnapshot {
  state: CircuitState;
  totalSamples: number;
  successCount: number;
  failureCount: number;
  failureRate: number;
  windowMinutes: number;
  minSamples: number;
  failureThreshold: number;
  evaluatedAt: string;
  telemetryAvailable: boolean;
}

export async function getProviderCircuitSnapshot(
  tenantId: string,
  providerKey: WhatsAppProviderKey,
  now: number = Date.now(),
  bypassCache = false,
): Promise<ProviderCircuitSnapshot> {
  const key = cacheKey(tenantId, providerKey);
  const cached = verdictCache.get(key);
  if (!bypassCache && cached && now - cached.at < cacheTtlMs()) {
    return cached.snapshot;
  }

  let state: CircuitState = "closed";
  let success = 0;
  let failure = 0;
  let telemetryAvailable = true;
  try {
    const from = new Date(now - windowMinutes() * 60 * 1000);
    const grouped = await prisma.providerHealthSample.groupBy({
      by: ["success"],
      where: {
        tenantId,
        providerKey,
        createdAt: { gte: from },
      },
      _count: { _all: true },
    });

    for (const row of grouped) {
      if (row.success) success = row._count._all;
      else failure = row._count._all;
    }
    const total = success + failure;
    state = classifyCircuit(
      { totalSamples: total, failureRate: total > 0 ? failure / total : 0 },
      { minSamples: minSamples(), failureThreshold: failureThreshold() },
    );
  } catch (err) {
    // Telemetry problem must never *cause* a failover. Stay closed.
    console.warn(
      "[provider-circuit] health lookup failed; treating primary as healthy:",
      (err as Error).message,
    );
    state = "closed";
    telemetryAvailable = false;
  }

  const totalSamples = success + failure;
  const snapshot: ProviderCircuitSnapshot = {
    state,
    totalSamples,
    successCount: success,
    failureCount: failure,
    failureRate: totalSamples > 0 ? failure / totalSamples : 0,
    windowMinutes: windowMinutes(),
    minSamples: minSamples(),
    failureThreshold: failureThreshold(),
    evaluatedAt: new Date(now).toISOString(),
    telemetryAvailable,
  };
  verdictCache.set(key, { snapshot, at: now });
  return snapshot;
}

export async function isCircuitOpen(
  tenantId: string,
  providerKey: WhatsAppProviderKey,
  now: number = Date.now(),
): Promise<boolean> {
  return (
    await getProviderCircuitSnapshot(tenantId, providerKey, now)
  ).state === "open";
}

/** Test/ops hook — drop the cached verdicts so the next call recomputes. */
export function resetCircuitCache(): void {
  verdictCache.clear();
}
