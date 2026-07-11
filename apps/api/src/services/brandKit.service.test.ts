import { describe, expect, it } from "vitest";
import { normalizeHex, toPublicBrandKit, buildBrandedDesign, PALETTE_PRESETS } from "./brandKit.service";

describe("normalizeHex", () => {
  it("accepts valid 6-digit hex and lowercases it", () => {
    expect(normalizeHex("#AABBCC", "#000000")).toBe("#aabbcc");
  });
  it("falls back on invalid input", () => {
    expect(normalizeHex("red", "#0f766e")).toBe("#0f766e");
    expect(normalizeHex("#fff", "#0f766e")).toBe("#0f766e");
    expect(normalizeHex(123, "#0f766e")).toBe("#0f766e");
  });
});

describe("toPublicBrandKit", () => {
  it("returns brand-safe defaults when no kit exists", () => {
    const k = toPublicBrandKit(null);
    expect(k.logoUrl).toBeNull();
    expect(k.primaryColor).toMatch(/^#[0-9a-f]{6}$/);
    expect(k.secondaryColor).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("PALETTE_PRESETS", () => {
  it("every preset has valid hex colors", () => {
    for (const p of PALETTE_PRESETS) {
      expect(p.primary).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.secondary).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("buildBrandedDesign", () => {
  const kit = {
    logoUrl: "https://cdn.example.com/logo.png",
    phone: "+91 12345",
    website: "https://glow.example.com",
    primaryColor: "#0f766e",
    secondaryColor: "#065f46",
  };

  it("maps the CTA type to a human label and carries brand fields", () => {
    const d = buildBrandedDesign(kit, { caption: "Hi", callToActionType: "BOOK" });
    expect(d.caption).toBe("Hi");
    expect(d.ctaLabel).toBe("Book now");
    expect(d.logoUrl).toBe(kit.logoUrl);
    expect(d.phone).toBe(kit.phone);
    expect(d.website).toBe(kit.website);
    expect(d.primaryColor).toBe("#0f766e");
  });

  it("has no CTA label when the post has no CTA", () => {
    const d = buildBrandedDesign(kit, { caption: "Hi" });
    expect(d.ctaLabel).toBeNull();
  });
});
