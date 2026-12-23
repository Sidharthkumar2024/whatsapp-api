import { describe, expect, it } from "vitest";
import { leadSourceLabel } from "./leadSource";

describe("leadSourceLabel", () => {
  it.each([["WHATSAPP", "WhatsApp"], ["api", "API"], ["REPEAT_BUYER", "Repeat buyer"], ["Trade fair", "Trade fair"]])("shows %s as %s", (source, label) => {
    expect(leadSourceLabel(source)).toBe(label);
  });
});
