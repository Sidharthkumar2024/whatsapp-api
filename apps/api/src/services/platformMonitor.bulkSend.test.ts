import { describe, expect, it } from "vitest";
import { classifyBulkSendVelocity } from "./platformMonitor.service";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("classifyBulkSendVelocity", () => {
  it("established tenant, normal volume, no baseline spike → no item", () => {
    const c = classifyBulkSendVelocity({
      tenantAgeMs: 90 * DAY_MS,
      last24hSent: 200,
      trailingDailyAverage: 180,
    });
    expect(c.severity).toBeNull();
  });

  it("new tenant (< 7 days) sending above the volume threshold → HIGH", () => {
    const c = classifyBulkSendVelocity({
      tenantAgeMs: 2 * DAY_MS,
      last24hSent: 1500,
      trailingDailyAverage: 0,
    });
    expect(c.severity).toBe("HIGH");
    expect(c.reason).toMatch(/new account/i);
  });

  it("new tenant under the volume threshold → no item", () => {
    const c = classifyBulkSendVelocity({
      tenantAgeMs: 2 * DAY_MS,
      last24hSent: 500,
      trailingDailyAverage: 0,
    });
    expect(c.severity).toBeNull();
  });

  it("established tenant with a >5x spike above baseline and meaningful volume → HIGH", () => {
    const c = classifyBulkSendVelocity({
      tenantAgeMs: 365 * DAY_MS,
      last24hSent: 600,
      trailingDailyAverage: 100,
    });
    expect(c.severity).toBe("HIGH");
    expect(c.reason).toMatch(/spiked/i);
  });

  it("spike below the minimum absolute volume floor → no item (avoids flagging tiny tenants)", () => {
    const c = classifyBulkSendVelocity({
      tenantAgeMs: 365 * DAY_MS,
      last24hSent: 50,
      trailingDailyAverage: 2,
    });
    expect(c.severity).toBeNull();
  });

  it("spike exactly at the multiplier boundary → HIGH", () => {
    const c = classifyBulkSendVelocity({
      tenantAgeMs: 365 * DAY_MS,
      last24hSent: 500,
      trailingDailyAverage: 100,
    });
    expect(c.severity).toBe("HIGH");
  });

  it("zero trailing average with sub-threshold volume for an old tenant → no item (no divide-by-zero false positive)", () => {
    const c = classifyBulkSendVelocity({
      tenantAgeMs: 365 * DAY_MS,
      last24hSent: 600,
      trailingDailyAverage: 0,
    });
    expect(c.severity).toBeNull();
  });
});
