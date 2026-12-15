import { describe, expect, it } from "vitest";
import { metaExactEventTime } from "./publicTemplateExactDelivery.service";
describe("Signed Meta exact occurrence time", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  it("keeps a delayed inbound's actual time instead of assigning ingestion time", () => { const happened = new Date("2026-12-13T11:00:00Z"); expect(metaExactEventTime(String(+happened / 1000), now)).toEqual(happened); });
  it.each([undefined, null, "", "invalid", "0", "1797163261", String((+now + 120000) / 1000), String((+now - 31 * 86400_000) / 1000)])("fails closed for missing/invalid/future/too old time %s", value => { expect(metaExactEventTime(value, now)).toBeNull(); });
});
