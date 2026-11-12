import { describe, expect, it } from "vitest";
import { FORM_STARTERS } from "./formStarters";

// Mirrors the server's form limits (whatsapp-forms.routes.ts).
const CHOICES = new Set(["MULTIPLE_CHOICE", "CHECKBOXES", "DROPDOWN"]);

describe("form starters", () => {
  it("offers a blank form and ten ready forms", () => {
    expect(FORM_STARTERS).toHaveLength(11);
    expect(new Set(FORM_STARTERS.map((s) => s.label)).size).toBe(11);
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
