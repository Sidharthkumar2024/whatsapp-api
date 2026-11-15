import { describe, expect, it, vi } from "vitest";

vi.mock("@nexaflow/db", () => ({ prisma: {} }));
vi.mock("../lib/queue", () => ({ getQueueConnection: vi.fn(), getWebhookQueue: vi.fn(), makeBullJobId: vi.fn(), QueueNames: {}, trackWorker: vi.fn() }));

import crypto from "node:crypto";
import { deliveryHeaders, RETRY_DELAYS_MS, signV2, verifySignatureV2 } from "./webhook.service";

const secret = "whsec_test";
const body = JSON.stringify({ event: "MESSAGE_STATUS", data: { status: "READ" } });

describe("webhook signatures v2", () => {
  it("signs '<timestamp>.<body>' and verifies within 5 minutes", () => {
    const t = 1_794_500_000;
    const header = signV2(secret, body, t);
    const expected = crypto.createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
    expect(header).toBe(`t=${t},v1=${expected}`);
    expect(verifySignatureV2(secret, body, header, t + 299)).toBe(true);
    expect(verifySignatureV2(secret, body, header, t + 301)).toBe(false);
    expect(verifySignatureV2(secret, `${body} `, header, t)).toBe(false);
    expect(verifySignatureV2("other", body, header, t)).toBe(false);
    expect(verifySignatureV2(secret, body, "garbage", t)).toBe(false);
  });

  it("sends a stable delivery id, the event, a fresh timestamp and both signatures", () => {
    const now = 1_794_500_000_000;
    const h = deliveryHeaders(secret, body, { event: "MESSAGE_STATUS", deliveryId: "d-1" }, now);
    expect(h).toMatchObject({ "X-NexaFlow-Event": "MESSAGE_STATUS", "X-NexaFlow-Delivery": "d-1", "X-NexaFlow-Timestamp": "1794500000" });
    expect(verifySignatureV2(secret, body, h["X-NexaFlow-Signature-256"], 1_794_500_000)).toBe(true);
    expect(h["X-NexaFlow-Signature"]).toBe(`sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`);
    const retry = deliveryHeaders(secret, body, { event: "MESSAGE_STATUS", deliveryId: "d-1" }, now + 60_000);
    expect(retry["X-NexaFlow-Delivery"]).toBe("d-1");
    expect(retry["X-NexaFlow-Timestamp"]).toBe("1794500060");
  });

  it("retries for about 21 hours", () => {
    const hours = RETRY_DELAYS_MS.reduce((a, b) => a + b, 0) / 3_600_000;
    expect(hours).toBeGreaterThan(20);
    expect(hours).toBeLessThan(22);
  });
});
