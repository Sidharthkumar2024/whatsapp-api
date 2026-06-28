import { describe, expect, it } from "vitest";
import { canTransition } from "./orderStatusCore";

describe("canTransition", () => {
  it("allows the forward path PLACED → CONFIRMED → PAID → SHIPPED", () => {
    expect(canTransition("PLACED", "CONFIRMED")).toBe(true);
    expect(canTransition("CONFIRMED", "PAID")).toBe(true);
    expect(canTransition("PAID", "SHIPPED")).toBe(true);
  });

  it("allows cancellation up to PAID, and refund-cancel from PAID", () => {
    expect(canTransition("PLACED", "CANCELLED")).toBe(true);
    expect(canTransition("PAID", "CANCELLED")).toBe(true);
  });

  it("rejects nonsensical jumps", () => {
    expect(canTransition("CANCELLED", "PAID")).toBe(false); // can't pay a cancelled order
    expect(canTransition("PAID", "PLACED")).toBe(false); // can't un-pay
    expect(canTransition("SHIPPED", "CANCELLED")).toBe(false); // terminal
    expect(canTransition("PLACED", "SHIPPED")).toBe(false); // must be paid first
  });

  it("treats same-status as an allowed no-op", () => {
    expect(canTransition("PAID", "PAID")).toBe(true);
  });

  it("rejects unknown statuses", () => {
    expect(canTransition("WAT", "PAID")).toBe(false);
  });
});
