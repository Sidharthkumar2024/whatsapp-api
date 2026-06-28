import { describe, expect, it } from "vitest";
import {
  captionOverLimitOn,
  isSupportedPlatform,
  normalizeHandle,
  platformLabel,
  SOCIAL_PLATFORMS,
} from "./socialCore";

describe("isSupportedPlatform", () => {
  it("accepts the canonical platforms, rejects anything else", () => {
    for (const p of SOCIAL_PLATFORMS) expect(isSupportedPlatform(p)).toBe(true);
    expect(isSupportedPlatform("MYSPACE")).toBe(false);
    expect(isSupportedPlatform(null)).toBe(false);
  });
});

describe("platformLabel", () => {
  it("maps to display labels, passes through unknowns", () => {
    expect(platformLabel("YOUTUBE")).toBe("YouTube");
    expect(platformLabel("LINKEDIN")).toBe("LinkedIn");
    expect(platformLabel("MYSPACE")).toBe("MYSPACE");
  });
});

describe("normalizeHandle", () => {
  it("trims, strips a leading @, removes inner whitespace", () => {
    expect(normalizeHandle("  @AcmeCorp ")).toBe("AcmeCorp");
    expect(normalizeHandle("@@brand name")).toBe("brandname");
  });
  it("returns '' for non-strings", () => {
    expect(normalizeHandle(null)).toBe("");
    expect(normalizeHandle(42)).toBe("");
  });
});

describe("captionOverLimitOn", () => {
  it("flags only the platforms whose limit the caption exceeds", () => {
    const caption = "a".repeat(300); // > X (280), < others
    expect(captionOverLimitOn(caption, ["X", "INSTAGRAM", "FACEBOOK"])).toEqual(["X"]);
  });
  it("returns [] when within every selected platform's limit", () => {
    expect(captionOverLimitOn("hello", ["X", "LINKEDIN"])).toEqual([]);
  });
  it("ignores unknown platforms", () => {
    expect(captionOverLimitOn("a".repeat(300), ["MYSPACE"])).toEqual([]);
  });
});
