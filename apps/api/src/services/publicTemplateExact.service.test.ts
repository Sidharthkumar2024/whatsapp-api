import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { inspectPublicExactTemplate, sendPublicExactTemplate } from "./publicTemplateExact.service";

const mocks = vi.hoisted(() => ({ key: vi.fn(), number: vi.fn(), template: vi.fn(), contact: vi.fn(), recipient: vi.fn(), attempt: vi.fn(), firstAttempt: vi.fn(), claim: vi.fn(), update: vi.fn(), transaction: vi.fn(), audit: vi.fn(), sender: vi.fn(), verify: vi.fn(), numberScope: vi.fn(), compliance: vi.fn(), afford: vi.fn(), debit: vi.fn(), throttle: vi.fn(), recordSend: vi.fn(), billing: vi.fn(), record: vi.fn(), send: vi.fn(), feature: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  apiKey: { findFirst: mocks.key }, wabaNumber: { findFirst: mocks.number }, whatsAppTemplate: { findFirst: mocks.template },
  contact: { upsert: mocks.contact, findFirst: mocks.recipient }, publicExactTemplateAttempt: { findUnique: mocks.attempt, findFirst: mocks.firstAttempt, createMany: mocks.claim, updateMany: mocks.update }, auditLog: { create: mocks.audit }, $transaction: mocks.transaction,
} }));
vi.mock("./conversationSend.service", () => ({ getReplySender: mocks.sender }));
vi.mock("./conversationTemplate.service", () => ({ verifyTemplateOnMeta: mocks.verify }));
vi.mock("./publicApiSend.service", () => ({ resolveApiNumber: mocks.numberScope }));
vi.mock("./compliance.service", () => ({ ComplianceScope: { TEMPLATE: "TEMPLATE" }, assertComplianceAllowed: mocks.compliance }));
vi.mock("./billing.service", () => ({ assertCanAffordMessage: mocks.afford, debitMessage: mocks.debit }));
vi.mock("./sendThrottle.service", () => ({ assertCanSend: mocks.throttle, recordSend: mocks.recordSend }));
vi.mock("./whatsapp/metaBilling", () => ({ resolveWhatsAppMessageBilling: mocks.billing }));
vi.mock("./whatsappConversation.service", () => ({ recordOutboundWhatsAppMessage: mocks.record }));
vi.mock("./whatsapp", () => ({ sendWhatsAppExactMetaTemplate: mocks.send }));
vi.mock("./features.service", () => ({ isPartnerBasicPlanTenant: mocks.feature }));
vi.mock("./webhook.service", () => ({ enqueueExactWebhookEvidence: vi.fn() }));
vi.mock("./publicTemplateExactDelivery.service", () => ({ createExactDeliveryEvidenceService: () => ({ replay: async () => false }) }));
const scope = { tenantId: "workspace-a", apiKeyId: "key-a" };
const selection = { templateId: "template-a", wabaNumberId: "number-a", language: "en" };
type Attempt = { id: string; tenantId: string; numberId: string; clientEventId: string; requestHash: string; status: string; providerMessageId?: string; messageId?: string };
function fixture() {
  const rows = new Map<string, Attempt>(), key = { id: "key-a", userId: "owner-a", keyHash: "synthetic-key-hash", wabaNumberId: "number-a", expiresAt: null };
  let keyActive = true, optedOut = false, optedIn = false;
  const template = { id: "template-a", name: "saved_notice", language: "en", category: "UTILITY", bodyText: "Invoice {{1}}", headerType: "NONE", footerText: null, buttons: [], templateType: "CUSTOM", metaTemplateId: "12345", updatedAt: new Date("2026-12-13T10:00:00Z") };
  mocks.key.mockImplementation(async ({ where }) => keyActive && where.id === scope.apiKeyId && where.tenantId === scope.tenantId ? { ...key } : null);
  mocks.number.mockResolvedValue({ id: "number-a", phoneNumberId: "123456", wabaId: "98765", accessToken: "synthetic-ciphertext", isPrimary: true, tenant: { wabaId: "98765" } });
  mocks.template.mockImplementation(async ({ where }) => where.id === template.id && where.tenantId === scope.tenantId && where.language === template.language ? { ...template } : null);
  mocks.numberScope.mockImplementation(async (_tenant, keyNumber: string | null, requested: string) => { if (keyNumber && keyNumber !== requested) throw new ApiError(ErrorCodes.NUMBER_NOT_ALLOWED, 403, "Wrong number"); return requested; });
  mocks.sender.mockResolvedValue({ phoneNumberId: "123456", accessToken: "synthetic-not-a-live-token" });
  mocks.feature.mockResolvedValue(false); mocks.verify.mockResolvedValue(undefined);
  mocks.contact.mockImplementation(async () => ({ id: "contact-a", optedOut, optedInAt: optedIn ? new Date("2026-12-01T00:00:00Z") : null })); mocks.recipient.mockImplementation(async ({ where }) => optedOut || where.optedInAt && !optedIn ? null : { id: "contact-a" });
  mocks.billing.mockResolvedValue({ metaBillingDirect: true }); mocks.record.mockResolvedValue({ id: "message-a" });
  mocks.attempt.mockImplementation(async ({ where }) => rows.get(where.tenantId_numberId_clientEventId.clientEventId) ?? null);
  mocks.firstAttempt.mockImplementation(async ({ where }) => [...rows.values()].find(row => row.id === where.id && row.tenantId === where.tenantId && row.numberId === where.numberId && (!where.status || row.status === where.status)) ?? null);
  mocks.claim.mockImplementation(async ({ data }) => { const row = data[0] as Attempt; if (rows.has(row.clientEventId)) return { count: 0 }; rows.set(row.clientEventId, structuredClone(row)); return { count: 1 }; });
  mocks.update.mockImplementation(async ({ where, data }) => { const row = [...rows.values()].find(row => row.id === where.id && row.status === where.status); if (!row) return { count: 0 }; Object.assign(row, data); return { count: 1 }; });
  const tx = { contact: { upsert: mocks.contact }, publicExactTemplateAttempt: { createMany: mocks.claim, updateMany: mocks.update }, auditLog: { create: mocks.audit } };
  mocks.transaction.mockImplementation(async work => work(tx));
  mocks.send.mockImplementation(async ({ beforeRequest }) => { await beforeRequest(); return "wamid.synthetic_exact"; });
  const input = async () => { const proof = await inspectPublicExactTemplate(scope, selection); return { ...selection, expectedRevision: proof.revision, expectedContentSha256: proof.contentSha256, clientEventId: "invoice:invoice-a", expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), phoneNumber: "+919000000001", bodyParams: ["SAVED-INV-1"] }; };
  return { rows, key, template, input, revoke: () => { keyActive = false; }, optOut: () => { optedOut = true; }, optIn: () => { optedIn = true; } };
}
beforeEach(() => vi.resetAllMocks());
describe("Exact public template contract: injected provider", () => {
  it("verifies the selected WABA and exact approved template, without a send or attempt", async () => {
    const q = fixture(), proof = await inspectPublicExactTemplate(scope, selection);
    expect(proof).toMatchObject({ numberId: "number-a", templateId: "template-a", metaTemplateId: "12345", language: "en", status: "APPROVED", contract: "NEXADLY_EXACT_TEMPLATE_V1" });
    expect(mocks.verify).toHaveBeenCalledWith("98765", "synthetic-not-a-live-token", expect.objectContaining({ id: "template-a", language: "en" }), { bodyParamsCount: 1, buttons: [] }, { strictResponse: true });
    expect(q.rows.size).toBe(0); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("sends one exact body with ledger/throttle/message recording and distinguishes acceptance from delivery", async () => {
    const q = fixture(), input = await q.input();
    expect(await sendPublicExactTemplate(scope, input)).toMatchObject({ status: "ACCEPTED", duplicate: false, metaMessageId: "wamid.synthetic_exact", delivered: false });
    expect(mocks.send).toHaveBeenCalledOnce(); expect(mocks.debit).toHaveBeenCalledOnce(); expect(mocks.recordSend).toHaveBeenCalledOnce(); expect(mocks.record).toHaveBeenCalledOnce();
    expect(JSON.stringify([...q.rows.values()])).not.toContain(input.phoneNumber); expect(JSON.stringify([...q.rows.values()])).not.toContain(input.bodyParams[0]);
    expect(await sendPublicExactTemplate(scope, input)).toMatchObject({ status: "ACCEPTED", duplicate: true }); expect(mocks.send).toHaveBeenCalledOnce();
  });
  it("fences racing requests for one event into one external fixture submission", async () => {
    const q = fixture(), input = await q.input(), results = await Promise.all([sendPublicExactTemplate(scope, input), sendPublicExactTemplate(scope, input)]);
    expect(results.filter(row => !row.duplicate)).toHaveLength(1); expect(mocks.send).toHaveBeenCalledOnce(); expect(q.rows.size).toBe(1);
  });
  it("rejects changed duplicate phone/values and holds the original identity", async () => {
    const q = fixture(), input = await q.input(); await sendPublicExactTemplate(scope, input);
    await expect(sendPublicExactTemplate(scope, { ...input, phoneNumber: "+919000000002" })).rejects.toMatchObject({ statusCode: 409 }); expect(mocks.send).toHaveBeenCalledOnce();
  });
  it("keeps a timeout uncertain and never retries that event", async () => {
    const q = fixture(), input = await q.input(); mocks.send.mockImplementationOnce(async ({ beforeRequest }) => { await beforeRequest(); throw Error("synthetic timeout"); });
    expect(await sendPublicExactTemplate(scope, input)).toMatchObject({ status: "UNCERTAIN", delivered: false });
    expect(await sendPublicExactTemplate(scope, input)).toMatchObject({ status: "UNCERTAIN", duplicate: true }); expect(mocks.send).toHaveBeenCalledOnce();
  });
  it("does not fall back to a different language or number", async () => {
    const q = fixture();
    await expect(inspectPublicExactTemplate(scope, { ...selection, language: "en_US" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(inspectPublicExactTemplate(scope, { ...selection, wabaNumberId: "foreign-number" })).rejects.toMatchObject({ statusCode: 403 }); expect(mocks.send).not.toHaveBeenCalled(); expect(q.rows.size).toBe(0);
  });
  it("does not accept a different key or account scope", async () => {
    const q = fixture();
    await expect(inspectPublicExactTemplate({ ...scope, tenantId: "foreign-account" }, selection)).rejects.toMatchObject({ statusCode: 401 });
    await expect(inspectPublicExactTemplate({ ...scope, apiKeyId: "foreign-key" }, selection)).rejects.toMatchObject({ statusCode: 401 });
    expect(mocks.verify).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled(); expect(q.rows.size).toBe(0);
  });
  it("rejects template/content revision changes before claim", async () => {
    const q = fixture(), input = await q.input(); q.template.bodyText = "Changed invoice {{1}}";
    await expect(sendPublicExactTemplate(scope, input)).rejects.toMatchObject({ statusCode: 409 }); expect(q.rows.size).toBe(0); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("rechecks the current API key after remote template verification", async () => {
    const q = fixture(), input = await q.input(); mocks.verify.mockImplementationOnce(async () => { q.revoke(); });
    await expect(sendPublicExactTemplate(scope, input)).rejects.toMatchObject({ statusCode: 401 }); expect(q.rows.size).toBe(0); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("rechecks contact opt-out immediately before submission and cancels the held attempt", async () => {
    const q = fixture(), input = await q.input(); mocks.send.mockImplementationOnce(async ({ beforeRequest }) => { q.optOut(); await beforeRequest(); return "wamid.must_not_send"; });
    expect(await sendPublicExactTemplate(scope, input)).toMatchObject({ status: "CANCELLED", delivered: false }); expect(mocks.debit).not.toHaveBeenCalled();
  });
  it("retains SENDING as a no-retry latch if final persistence fails after provider acceptance", async () => {
    const q = fixture(), input = await q.input(); mocks.update.mockRejectedValue(Error("fixture persistence unavailable"));
    expect(await sendPublicExactTemplate(scope, input)).toMatchObject({ status: "UNCERTAIN", delivered: false });
    expect(await sendPublicExactTemplate(scope, input)).toMatchObject({ status: "SENDING", duplicate: true }); expect(mocks.send).toHaveBeenCalledOnce();
  });
  it("binds an approved MARKETING category to exact evidence and requires saved opt-in", async () => {
    const q = fixture(); q.template.category = "MARKETING"; const proof = await inspectPublicExactTemplate(scope, selection); expect(proof.category).toBe("MARKETING");
    const input = await q.input(); await expect(sendPublicExactTemplate(scope, input)).rejects.toMatchObject({ statusCode: 403 }); expect(q.rows.size).toBe(0);
    q.optIn(); expect(await sendPublicExactTemplate(scope, input)).toMatchObject({ status: "ACCEPTED", delivered: false }); expect(mocks.send).toHaveBeenCalledOnce();
  });
  it("rejects a changed category against the old evidence without a client category override", async () => {
    const q = fixture(), input = await q.input(); q.template.category = "MARKETING"; q.optIn();
    await expect(sendPublicExactTemplate(scope, input)).rejects.toMatchObject({ statusCode: 409 }); expect(q.rows.size).toBe(0); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("rejects expired intents before claim and checks the same deadline again at actual submission", async () => {
    const q = fixture(), input = await q.input();
    await expect(sendPublicExactTemplate(scope, { ...input, expiresAt: new Date(Date.now() - 1).toISOString() })).rejects.toMatchObject({ statusCode: 409 }); expect(q.rows.size).toBe(0);
    let current = Date.now(); const deadline = current + 1000, time = vi.spyOn(Date, "now").mockImplementation(() => current);
    try {
      mocks.send.mockImplementationOnce(async ({ beforeRequest }) => { current = deadline; await beforeRequest(); return "wamid.must_not_send"; });
      expect(await sendPublicExactTemplate(scope, { ...input, expiresAt: new Date(deadline).toISOString() })).toMatchObject({ status: "CANCELLED", delivered: false }); expect(mocks.debit).not.toHaveBeenCalled();
    } finally { time.mockRestore(); }
  });
});
