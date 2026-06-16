import { describe, expect, it } from "vitest";
import { getPath } from "./nodes";

// getPath powers the API_CONTROLLED_MESSAGE node's responsePath extraction.
describe("getPath", () => {
  const obj = { data: { reply: { text: "hello" }, items: [1, 2] }, ok: true };

  it("returns the whole value for an empty path", () => {
    expect(getPath(obj, "")).toBe(obj);
  });

  it("drills into nested keys", () => {
    expect(getPath(obj, "data.reply.text")).toBe("hello");
  });

  it("returns undefined for a missing segment", () => {
    expect(getPath(obj, "data.missing.text")).toBeUndefined();
  });

  it("returns undefined when drilling into a non-object", () => {
    expect(getPath(obj, "ok.nope")).toBeUndefined();
  });
});
