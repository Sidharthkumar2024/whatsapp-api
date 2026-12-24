import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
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
    expect(matchesTriggerKeyword("show catalogue", "catalogue")).toBe(true);
    expect(matchesTriggerKeyword("What is the Price?", "price")).toBe(true);
    expect(matchesTriggerKeyword("price, please", "price")).toBe(true);
    expect(matchesTriggerKeyword("इसकी कीमत?", "कीमत")).toBe(true);
    expect(matchesTriggerKeyword("priceless", "price")).toBe(false);
    expect(matchesTriggerKeyword("reprice it", "price")).toBe(false);
    expect(matchesTriggerKeyword("this", "hi")).toBe(false);
    expect(matchesTriggerKeyword("कीमतें", "कीमत")).toBe(false);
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

  it("loads Nexadly test conditions from the exact owned WhatsApp thread and rejects foreign or absent receiving identities", async () => {
    const bundle = JSON.parse(readFileSync(new URL("../../../../../outputs/nexadly-test-assets-2026-12-11/drafts.json", import.meta.url), "utf8")) as {
      scope: { tenantId: string }; visualFlow: { definition: { nodes: Array<{ config: { triggerOptions?: { conditions: unknown } } }> } };
    };
    const conditions = bundle.visualFlow.definition.nodes[0].config.triggerOptions!.conditions;
    const tenantId = bundle.scope.tenantId;
    findContact.mockResolvedValue({ name: "Own test", phoneNumber: "+917510020067", tags: [] });
    findTenant.mockResolvedValue({ wabaDisplayPhoneNumber: "+15556344618", wabaPhoneNumber: "1523821314146220" });
    const thread = { isActive: true, pendingSince: null, lastInboundAt: new Date(), wabaNumberId: "test-number", wabaNumber: { tenantId, displayPhoneNumber: "+15556344618", phoneNumberId: "1523821314146220" } };
    findConversation.mockResolvedValue(thread);
    const input = { tenantId, contactId: "own-contact", conversationId: "own-thread", conditions: [conditions] };
    expect(matchesConditionGroups(conditions, await loadConditionFields(input))).toBe(true);
    expect(findConversation).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: "own-thread", contactId: "own-contact", tenantId, channel: "WHATSAPP" } }));
    findConversation.mockResolvedValue({ ...thread, wabaNumber: { ...thread.wabaNumber, tenantId: "other-tenant" } });
    expect(matchesConditionGroups(conditions, await loadConditionFields(input))).toBe(false);
    findConversation.mockResolvedValue(null);
    expect(matchesConditionGroups(conditions, await loadConditionFields(input))).toBe(false);
    findConversation.mockResolvedValue(thread);
    findContact.mockResolvedValue({ name: "Other customer", phoneNumber: "+919999999999", tags: [] });
    expect(matchesConditionGroups(conditions, await loadConditionFields(input))).toBe(false);
  });
});

it("matches greetings in English, Hinglish and Hindi as whole words", () => {
  for (const [message, word] of [["Hi!", "hi"], ["HELLO bhai", "hello"], ["नमस्ते जी", "नमस्ते"], ["हेलो", "हेलो"], ["ye kitne ka hai?", "kitne ka"]]) expect(matchesTriggerKeyword(message, word)).toBe(true);
  for (const [message, word] of [["this one", "hi"], ["shipping", "hi"], ["हायवे", "हाय"]]) expect(matchesTriggerKeyword(message, word)).toBe(false);
});
