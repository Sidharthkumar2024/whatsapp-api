import { describe, expect, it } from "vitest";
import { classifyTemplateRejectionRate } from "./platformMonitor.service";

describe("classifyTemplateRejectionRate", () => {
  it("below minimum decided volume → no item, regardless of rate", () => {
    expect(
      classifyTemplateRejectionRate({ decided: 4, rejected: 4 }).severity,
    ).toBeNull();
  });

  it("healthy rate at sufficient volume → no item", () => {
    const c = classifyTemplateRejectionRate({ decided: 10, rejected: 2 });
    expect(c.severity).toBeNull();
    expect(c.rate).toBeCloseTo(0.2);
  });

  it("rate at the HIGH threshold (40%) → HIGH", () => {
    const c = classifyTemplateRejectionRate({ decided: 10, rejected: 4 });
    expect(c.severity).toBe("HIGH");
  });

  it("rate at the URGENT threshold (70%) → URGENT", () => {
    const c = classifyTemplateRejectionRate({ decided: 10, rejected: 7 });
    expect(c.severity).toBe("URGENT");
  });

  it("just under the HIGH threshold → no item", () => {
    const c = classifyTemplateRejectionRate({ decided: 10, rejected: 3 });
    expect(c.severity).toBeNull();
  });

  it("zero decided → no item, no divide-by-zero", () => {
    const c = classifyTemplateRejectionRate({ decided: 0, rejected: 0 });
    expect(c.severity).toBeNull();
    expect(c.rate).toBe(0);
  });

  it("100% rejected at sufficient volume → URGENT", () => {
    const c = classifyTemplateRejectionRate({ decided: 5, rejected: 5 });
    expect(c.severity).toBe("URGENT");
    expect(c.rate).toBe(1);
  });
});
