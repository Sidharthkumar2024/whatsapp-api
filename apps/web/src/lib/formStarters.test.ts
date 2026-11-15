import { describe, expect, it } from "vitest";
import { BLANK_FORM_STARTER, FORM_STARTER_CATEGORIES, FORM_STARTERS } from "./formStarters";

// Mirrors the server's form limits (whatsapp-forms.routes.ts).
const CHOICES = new Set(["MULTIPLE_CHOICE", "CHECKBOXES", "DROPDOWN"]);

describe("form starters", () => {
  it("keeps the blank form separate and includes each connector's four form drafts", () => {
    expect(BLANK_FORM_STARTER.questions).toEqual([]);
    for (const provider of ["Shopify", "WooCommerce", "Shiprocket"]) {
      expect(FORM_STARTERS.filter((starter) => starter.name.startsWith(`${provider} `))).toHaveLength(4);
    }
    expect(new Set(FORM_STARTERS.map((s) => s.label)).size).toBe(FORM_STARTERS.length);
    expect(new Set(FORM_STARTERS.map((s) => s.category))).toEqual(new Set(FORM_STARTER_CATEGORIES));
  });
  it.each(FORM_STARTERS.map((s) => [s.label, s] as const))("%s fits the server's limits", (_label, starter) => {
    expect(starter.name.length).toBeLessThanOrEqual(120);
    expect((starter.description ?? "").length).toBeLessThanOrEqual(300);
    expect(Boolean(starter.questions) !== Boolean(starter.screens)).toBe(true);
    const screens = starter.screens ?? [];
    expect(screens.length).toBeLessThanOrEqual(10);
    expect(new Set(screens.map((s) => s.id)).size).toBe(screens.length);
    for (const screen of screens) {
      expect(screen.id).toMatch(/^[A-Z][A-Z_]{0,49}$/);
      expect(screen.id).not.toBe("SUCCESS");
      expect(screen.title.length).toBeLessThanOrEqual(30);
      expect((screen.buttonLabel ?? "").length).toBeLessThanOrEqual(20);
    }
    const questions = starter.questions ?? screens.flatMap((s) => s.questions);
    expect(questions.length).toBeGreaterThan(0);
    expect(questions.length).toBeLessThanOrEqual(50);
    for (const q of questions) {
      expect(q.label.trim().length).toBeGreaterThan(0);
      expect(q.label.length).toBeLessThanOrEqual(160);
      if (CHOICES.has(q.type)) {
        expect(q.options!.length).toBeGreaterThanOrEqual(2);
        expect(q.options!.length).toBeLessThanOrEqual(20);
        expect(q.options!.every((o) => o.length <= 60)).toBe(true);
      }
    }
  });
});
