import { describe, expect, it } from "vitest";
import { computeLadderStage } from "./complianceEscalation.service";

const URGENT = { severity: "URGENT" as const };
const HIGH = { severity: "HIGH" as const };
const MEDIUM = { severity: "MEDIUM" as const };

describe("computeLadderStage", () => {
  it("no signals → NONE", () => {
    expect(computeLadderStage([]).stage).toBe("NONE");
  });

  it("a single medium signal → WARN", () => {
    expect(computeLadderStage([MEDIUM]).stage).toBe("WARN");
  });

  it("a single high signal → THROTTLE", () => {
    expect(computeLadderStage([HIGH]).stage).toBe("THROTTLE");
  });

  it("two medium signals → THROTTLE", () => {
    expect(computeLadderStage([MEDIUM, MEDIUM]).stage).toBe("THROTTLE");
  });

  it("a single urgent signal → BLOCK", () => {
    expect(computeLadderStage([URGENT]).stage).toBe("BLOCK");
  });

  it("two high signals → BLOCK", () => {
    expect(computeLadderStage([HIGH, HIGH]).stage).toBe("BLOCK");
  });

  it("two urgent signals → SUSPEND", () => {
    expect(computeLadderStage([URGENT, URGENT]).stage).toBe("SUSPEND");
  });

  it("one urgent + two high → SUSPEND", () => {
    expect(computeLadderStage([URGENT, HIGH, HIGH]).stage).toBe("SUSPEND");
  });

  it("one urgent + one high → BLOCK (not yet SUSPEND)", () => {
    expect(computeLadderStage([URGENT, HIGH]).stage).toBe("BLOCK");
  });

  it("escalation order is monotonic: adding signals never de-escalates", () => {
    const stages = ["NONE", "WARN", "THROTTLE", "BLOCK", "SUSPEND"];
    const rank = (s: string) => stages.indexOf(s);

    expect(rank(computeLadderStage([]).stage)).toBeLessThan(
      rank(computeLadderStage([MEDIUM]).stage),
    );
    expect(rank(computeLadderStage([MEDIUM]).stage)).toBeLessThan(
      rank(computeLadderStage([HIGH]).stage),
    );
    expect(rank(computeLadderStage([HIGH]).stage)).toBeLessThan(
      rank(computeLadderStage([URGENT]).stage),
    );
    expect(rank(computeLadderStage([URGENT]).stage)).toBeLessThan(
      rank(computeLadderStage([URGENT, URGENT]).stage),
    );
  });

  it("returns a non-empty reason whenever stage is not NONE", () => {
    expect(computeLadderStage([MEDIUM]).reason).not.toBe("");
    expect(computeLadderStage([URGENT, URGENT]).reason).not.toBe("");
  });
});
