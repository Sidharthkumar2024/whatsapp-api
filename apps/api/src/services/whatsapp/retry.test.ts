import { describe, expect, it } from "vitest";
import { isRetryableSendError } from "./retry";

// The asymmetry this classifier protects: a failed send is recoverable
// upstream, a duplicate WhatsApp message is not. Every ambiguous case must
// resolve to "do not retry".

describe("isRetryableSendError — safe to re-attempt elsewhere", () => {
  it("retries 503 (server refusing outright)", () => {
    expect(isRetryableSendError({ statusCode: 503 })).toBe(true);
  });

  it("retries 429 (rate limited — never processed)", () => {
    expect(isRetryableSendError({ statusCode: 429 })).toBe(true);
  });

  it("reads `status` as well as `statusCode`", () => {
    expect(isRetryableSendError({ status: 503 })).toBe(true);
  });

  it.each([
    "ECONNREFUSED",
    "ENOTFOUND",
    "EAI_AGAIN",
    "ECONNRESET",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "EPIPE",
    "UND_ERR_CONNECT_TIMEOUT",
  ])("retries transport code %s (connection never established)", (code) => {
    expect(isRetryableSendError({ code })).toBe(true);
  });

  it("finds the network code nested under `cause` (undici shape)", () => {
    const err = new TypeError("fetch failed");
    (err as unknown as { cause: unknown }).cause = { code: "ECONNREFUSED" };
    expect(isRetryableSendError(err)).toBe(true);
  });
});

describe("isRetryableSendError — the double-send hazards", () => {
  it("does NOT retry 502 — every adapter throws it for 'no message id returned', which happens AFTER the provider accepted the message", () => {
    expect(isRetryableSendError({ statusCode: 502 })).toBe(false);
  });

  it("does NOT retry 500 — ambiguous, may have been partially processed", () => {
    expect(isRetryableSendError({ statusCode: 500 })).toBe(false);
  });

  it("does NOT retry 504 — upstream may have processed it; only the response was lost", () => {
    expect(isRetryableSendError({ statusCode: 504 })).toBe(false);
  });

  it.each([
    "ETIMEDOUT",
    "ESOCKETTIMEDOUT",
    "UND_ERR_HEADERS_TIMEOUT",
    "UND_ERR_BODY_TIMEOUT",
  ])("does NOT retry read/response timeout %s — request was already sent", (code) => {
    expect(isRetryableSendError({ code })).toBe(false);
  });

  it("does NOT retry AbortError — the send may already be in flight", () => {
    const err = new Error("aborted");
    err.name = "AbortError";
    expect(isRetryableSendError(err)).toBe(false);
  });
});

describe("isRetryableSendError — errors the fallback would repeat", () => {
  it.each([400, 401, 403, 404, 422])(
    "does NOT retry %i (bad message or bad credentials — fallback fails identically)",
    (statusCode) => {
      expect(isRetryableSendError({ statusCode })).toBe(false);
    },
  );

  it("does NOT retry a 2xx-shaped error (nonsensical, but must not retry)", () => {
    expect(isRetryableSendError({ statusCode: 200 })).toBe(false);
  });
});

describe("isRetryableSendError — totality", () => {
  it.each([null, undefined, "boom", 42, true])(
    "returns false for non-object input %p",
    (input) => {
      expect(isRetryableSendError(input)).toBe(false);
    },
  );

  it("returns false for a plain Error with no code or status", () => {
    expect(isRetryableSendError(new Error("something went wrong"))).toBe(false);
  });

  it("returns false for an unrecognized transport code", () => {
    expect(isRetryableSendError({ code: "ESOMETHINGNEW" })).toBe(false);
  });

  it("a status always wins over a retryable-looking nested code (we got a response, so it reached the provider)", () => {
    expect(isRetryableSendError({ statusCode: 502, code: "ECONNREFUSED" })).toBe(false);
  });

  it("survives a self-referential cause chain without hanging", () => {
    const err: Record<string, unknown> = { message: "loop" };
    err.cause = err;
    expect(isRetryableSendError(err)).toBe(false);
  });
});
