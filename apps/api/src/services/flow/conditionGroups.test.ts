import { describe, expect, it, vi } from "vitest";
import { loadConditionFields, matchesConditionGroups, matchesTriggerKeyword, validateTriggerOptions } from "./conditionGroups";

const { findConversation, findTenant, findContact, getHours } = vi.hoisted(() => ({
  findConversation: vi.fn(), findTenant: vi.fn(), findContact: vi.fn(), getHours: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: {
  conversation: { findFirst: findConversation }, tenant: { findUnique: findTenant }, contact: { findFirst: findContact },
} }));
vi.mock("../businessHours.service", async (original) => ({ ...await original<typeof import("../businessHours.service")>(), getBusinessHours: getHours }));

describe("chatbot keyword modes", () => {
  it("preserves legacy keyword matching and supports explicit exact, contains, and starts-with modes", () => {
    expect(matchesTriggerKeyword("show catalogue please", "catalogue")).toBe(true);
    expect(matchesTriggerKeyword("show catalogue", "catalogue")).toBe(false);
    expect(matchesTriggerKeyword("  Catalogue  ", "catalogue", "exact")).toBe(true);
    expect(matchesTriggerKeyword("show catalogue", "catalogue", "contains")).toBe(true);
    expect(matchesTriggerKeyword("Catalogues", "catalogue", "startsWith")).toBe(true);
    expect(matchesTriggerKeyword("show catalogue", "catalogue", "startsWith")).toBe(false);
  });

  it("executes safe regex, rejects unsupported constructs, and handles repeated alternatives in untrusted input", () => {
    expect(matchesTriggerKeyword("Catalogue 24", "^catalogue [0-9]+$", "regex")).toBe(true);
    expect(matchesTriggerKeyword(`${"a".repeat(4096)}!`, "^(a|aa)+$", "regex")).toBe(false);
    expect(() => validateTriggerOptions({ keywordMatch: "regex" }, "keyword", ["(?<=order)paid"])).toThrow(/valid regular expression/);
    expect(() => validateTriggerOptions({ keywordMatch: "regex" }, "keyword", ["(a)\\1"])).toThrow(/valid regular expression/);
  });
});

describe("chatbot condition groups", () => {
  const conditions = { mode: "all", groups: [
    { mode: "all", rules: [{ field: "contactTag", operator: "equals", value: "partner" }] },
    { mode: "any", rules: [{ field: "message", operator: "startsWith", value: "catalogue" }, { field: "contactName", operator: "equals", value: "Asha" }] },
  ] };

  it("evaluates all groups and any rules using the requested contact fields", () => {
    expect(matchesConditionGroups(conditions, { message: "Catalogue please", contactTag: ["other", "PARTNER"] })).toBe(true);
    expect(matchesConditionGroups(conditions, { message: "Help", contactName: "Asha", contactTag: ["partner"] })).toBe(true);
    expect(matchesConditionGroups(conditions, { message: "Catalogue please", contactTag: ["other"] })).toBe(false);
    expect(matchesConditionGroups({ ...conditions, mode: "any" }, { message: "Catalogue please" })).toBe(true);
    expect(matchesConditionGroups({ mode: "all", groups: [] }, {})).toBe(true);
  });

  it("reads the actual thread and business time and handles formatted numbers, missing values, and negative tags", async () => {
    const rules = [{ field: "conversationStatus", operator: "equals", value: "pending" },
      { field: "serviceWindow", operator: "equals", value: "closed" },
      { field: "weekday", operator: "equals", value: "Friday" },
      { field: "localTime", operator: "equals", value: "09:30" },
      { field: "whatsappNumber", operator: "equals", value: "919123456789" },
      { field: "contactTag", operator: "notEquals", value: "blocked" },
      { field: "answer", operator: "equals", path: "form.answer", value: "confirmed" }];
    const groups = { mode: "all", groups: [{ mode: "all", rules }] };
    findConversation.mockResolvedValue({ isActive: true, pendingSince: new Date(), lastInboundAt: new Date("2026-11-11T06:00:00Z"), wabaNumberId: "saved-number", wabaNumber: { tenantId: "tenant-a", displayPhoneNumber: "+91 91234 56789" } });
    getHours.mockResolvedValue({ timezone: "Asia/Kolkata", enabled: false, schedule: [], holidays: [] });
    findContact.mockResolvedValue({ tags: ["customer"] });
    const input = { tenantId: "tenant-a", contactId: "contact-a", conversationId: "thread-a", conditions: [groups], at: new Date("2026-11-13T04:00:00Z"), answers: { form: { answer: "confirmed" } } };
    const fields = await loadConditionFields(input);
    expect(findConversation).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", contactId: "contact-a", id: "thread-a", channel: "WHATSAPP" } }));
    expect(matchesConditionGroups(groups, fields)).toBe(true);
    expect(matchesConditionGroups(groups, { ...fields, contactTag: ["customer", "blocked"] })).toBe(false);
    expect(matchesConditionGroups(groups, { ...fields, answers: {} })).toBe(false);
  });
});
