import { describe, expect, it } from "vitest";
import { isDelivered, webhookHealth } from "./webhookHealth";

const at = new Date("2026-11-27T06:00:00.000Z");

describe("webhookHealth", () => {
  it("reports an endpoint that never received anything", () => {
    expect(webhookHealth({ latest: null, delivered24h: 0, failed24h: 0 })).toEqual({
      status: "NO_DELIVERIES", lastAttemptAt: null, lastStatusCode: null, delivered24h: 0, failed24h: 0,
    });
  });

  it("is healthy when the latest attempt worked and nothing failed today", () => {
    expect(webhookHealth({ latest: { createdAt: at, statusCode: 204 }, delivered24h: 12, failed24h: 0 }).status).toBe("HEALTHY");
  });

  it("is degraded when it works now but failed in the last 24 hours", () => {
    const health = webhookHealth({ latest: { createdAt: at, statusCode: 200 }, delivered24h: 9, failed24h: 3 });
    expect(health.status).toBe("DEGRADED");
    expect(health.lastAttemptAt).toBe(at.toISOString());
  });

  it("is failing when the latest attempt failed or got no answer", () => {
    expect(webhookHealth({ latest: { createdAt: at, statusCode: 500 }, delivered24h: 40, failed24h: 1 }).status).toBe("FAILING");
    expect(webhookHealth({ latest: { createdAt: at, statusCode: null }, delivered24h: 0, failed24h: 1 }).status).toBe("FAILING");
  });

  it("counts only 2xx answers as delivered", () => {
    expect([199, 200, 299, 300, 404, null].map(isDelivered)).toEqual([false, true, true, false, false, false]);
  });
});
