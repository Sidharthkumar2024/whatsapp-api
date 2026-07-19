// ----------------------------------------------------------------------------
// In-send provider retry — classifier.
//
// The shipped health-based failover (providerCircuit.service.ts) reroutes
// *future* sends once a primary has already accumulated failures. It does
// nothing for the send that is failing right now. This module decides whether
// a send that just threw may be immediately re-attempted on the route's
// fallback provider.
//
// THE GOVERNING HAZARD: a duplicate WhatsApp message is worse than a failed
// one. A failed send surfaces to the caller (which already has queue/retry
// semantics upstream) and costs nothing; a duplicate reaches the customer,
// burns a conversation credit, and is a compliance problem we cannot undo.
// The two outcomes are NOT symmetric, so this classifier is deliberately
// biased toward NOT retrying: it retries only when the evidence says the
// provider could not possibly have processed the message, and treats every
// ambiguous or unrecognized failure as non-retryable.
//
// Concretely, that rules out some codes a naive "5xx = retry" rule would take:
//
//   • 502 — EVERY adapter in providers/ throws 502 for "no message id
//     returned", which happens AFTER the provider returned HTTP ok and
//     therefore after it accepted the message. Retrying 502 would double-send.
//     (See meta.ts unwrapMessageId and its equivalents.)
//   • 500 — ambiguous; the provider may have partially processed the send.
//   • 504 — a gateway timeout means upstream may well have received and
//     processed the request; only the response was lost.
//   • read/response timeouts — same ambiguity: the request was fully sent.
//   • 4xx other than 429 — the message itself is bad (bad number, unapproved
//     template) or the credentials are wrong. The fallback fails identically,
//     so a retry wastes a call and hides a config error the operator must see.
//
// What is left is the set where a compliant server/transport guarantees the
// send did not happen: a connection that was never established, and the two
// statuses whose semantics are "I am refusing this request outright".
// ----------------------------------------------------------------------------

/**
 * HTTP statuses safe to re-attempt elsewhere.
 *   429 Too Many Requests   — rejected outright, never processed.
 *   503 Service Unavailable — the server is declaring it cannot handle it.
 * Both are standardized as "this request was not acted upon".
 */
const RETRYABLE_STATUSES = new Set([429, 503]);

/**
 * Transport-level codes meaning the connection was never established, so the
 * request bytes never reached the provider. Read/response timeouts are
 * deliberately absent — by then the request has been sent and the outcome is
 * unknowable from our side.
 */
const RETRYABLE_TRANSPORT_CODES = new Set([
  "ECONNREFUSED", // nothing listening
  "ENOTFOUND", // DNS miss
  "EAI_AGAIN", // DNS temporary failure
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ECONNRESET", // connection dropped before a response
  "EPIPE",
  "UND_ERR_CONNECT_TIMEOUT", // undici: TCP connect never completed
]);

/** Collect `code`-ish strings from an error and its `cause` chain (undici
 *  nests the real network code under `cause`). Depth-capped so a self-
 *  referential cause can't spin. */
function collectCodes(err: unknown): string[] {
  const out: string[] = [];
  let cur: unknown = err;
  for (let depth = 0; depth < 5 && cur && typeof cur === "object"; depth += 1) {
    const e = cur as Record<string, unknown>;
    if (typeof e.code === "string") out.push(e.code.toUpperCase());
    if (typeof e.name === "string") out.push(e.name.toUpperCase());
    cur = e.cause;
  }
  return out;
}

/** HTTP status carried by an adapter's ApiError, if any. */
function statusOf(err: unknown): number | null {
  if (!err || typeof err !== "object") return null;
  const e = err as Record<string, unknown>;
  if (typeof e.statusCode === "number") return e.statusCode;
  if (typeof e.status === "number") return e.status;
  return null;
}

/**
 * May this failed send be immediately re-attempted on the fallback provider?
 *
 * Pure and total: any input it cannot positively classify as "the provider
 * never got it" returns false. Callers must treat false as "surface the
 * original error", never as "try something else".
 */
export function isRetryableSendError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;

  // An HTTP status means we got a response, so the request definitely
  // reached the provider. Only the two explicit-refusal codes are safe.
  const status = statusOf(err);
  if (status !== null) return RETRYABLE_STATUSES.has(status);

  // No status: a transport failure. Safe only when the connection itself
  // never came up. Timeouts and anything unrecognized fall through to false.
  return collectCodes(err).some((c) => RETRYABLE_TRANSPORT_CODES.has(c));
}
