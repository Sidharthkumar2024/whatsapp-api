import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { EXACT_TEMPLATE_CONTRACT, EXACT_TEMPLATE_ORIGIN, exactBodyPositions, exactTemplateContentHash, exactTemplateSendSchema } from "./exactTemplateApiContract";

const valid = { wabaNumberId: "number-a", language: "en_US", templateId: "template-a", expectedRevision: "revision-a",
  expectedContentSha256: "a".repeat(64), clientEventId: "invoice:123", expiresAt: "2026-12-13T12:00:00.000Z",
  phoneNumber: "+919876543210", bodyParams: ["INV-123"] };
describe("Chair Manage exact-template wire contract", () => {
  it("uses the exact existing client content tuple", () => {
    const proof = { contract: EXACT_TEMPLATE_CONTRACT, origin: EXACT_TEMPLATE_ORIGIN, providerTenantId: "tenant-a", apiKeyId: "key-a", numberId: "number-a",
      templateId: "template-a", metaTemplateId: "12345", revision: "r1", status: "APPROVED" as const, category: "UTILITY" as const,
      name: "paid_receipt", language: "en_US", headerFormat: "NONE" as const, body: "Invoice {{1}}", footer: "" as const, buttons: [] as [] };
    const tuple = ["NEXADLY_EXACT_TEMPLATE_V1", "https://api.nexadly.com", "tenant-a", "key-a", "number-a", "template-a", "12345", "r1", "APPROVED", "UTILITY", "paid_receipt", "en_US", "NONE", "Invoice {{1}}", "", []];
    expect(exactTemplateContentHash(proof)).toBe(createHash("sha256").update(JSON.stringify(tuple)).digest("hex"));
    expect(exactTemplateContentHash({ ...proof, apiKeyId: "key-b" })).not.toBe(exactTemplateContentHash(proof));
  });
  it("accepts the actual strict client body without tenant/key authority fields", () => expect(exactTemplateSendSchema.parse(valid)).toEqual(valid));
  it.each([
    { tenantId: "other-tenant" }, { apiKeyId: "forged-key" }, { text: "raw message" }, { bodyParams: ["line\nbreak"] },
    { bodyParams: ["\u200bhidden"] }, { phoneNumber: "919876543210" }, { clientEventId: "bad event" },
    { bodyParams: Array(21).fill("value") }, { expectedContentSha256: "invalid" }, { language: "arbitrary" },
  ])("rejects unsupported or authority-bearing input %j", change => expect(exactTemplateSendSchema.safeParse({ ...valid, ...change }).success).toBe(false));
  it.each(["Hello {{2}}", "{{name}}", "{{1}} {{3}}", "{{1}} {{unfinished"])("rejects non-positional or sparse body %s", body => expect(exactBodyPositions(body)).toBeNull());
  it("handles repeated positions without inventing extra parameters", () => expect(exactBodyPositions("{{1}} then {{2}} and {{1}} again")).toEqual([1, 2]));
});
