import { expect, it } from "vitest";
import { isGsm7Text, smsSegments } from "@nexaflow/shared";
it("counts each GSM escape character as two septets at the single-message boundary", () => {
  for (const character of ["€", "[", "]", "{", "}", "\\", "^", "|", "~", "\f"]) {
    expect(isGsm7Text(character)).toBe(true); expect(smsSegments("a".repeat(158) + character)).toBe(1); expect(smsSegments("a".repeat(159) + character)).toBe(2);
  }
  expect(isGsm7Text("_")).toBe(true); expect(smsSegments("_".repeat(160))).toBe(1);
});
it("uses multipart 153-septet boundaries and never splits an escape pair", () => {
  expect(smsSegments("a".repeat(306))).toBe(2); expect(smsSegments("a".repeat(307))).toBe(3);
  expect(smsSegments("€".repeat(152))).toBe(2); expect(smsSegments("€".repeat(153))).toBe(3);
  expect(smsSegments("a".repeat(152) + "€" + "a".repeat(152))).toBe(3);
});
it("preserves existing Unicode UTF-16 code-unit boundaries", () => {
  expect(isGsm7Text("你好")).toBe(false); expect(smsSegments("你".repeat(70))).toBe(1); expect(smsSegments("你".repeat(71))).toBe(2);
  expect(smsSegments("😀".repeat(35))).toBe(1); expect(smsSegments("😀".repeat(36))).toBe(2); expect(smsSegments("")).toBe(0);
});
