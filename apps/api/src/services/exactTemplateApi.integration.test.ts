import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { createExactTemplateApi, exactEventCorrelation } from "./exactTemplateApi.service";
import { exactHash, type ExactTemplateSendInput } from "./exactTemplateApiContract";
import type { sendWhatsAppTemplate } from "./whatsapp";
import { getCommerceStarterCatalog } from "@nexaflow/shared";
import { importCommerceStarters } from "./commerceStarterImport.service";

const url = process.env.CHAIRMANAGE_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
const tenants: string[] = [];
async function fixture() {
  const id = randomUUID().replaceAll("-", "");
  const tenant = await prisma.tenant.create({ data: { name: "Isolated Chair Manage fixture", type: "DIRECT", wabaId: `waba_${id}`,
    wabaPhoneNumber: `phone_${id}`, wabaAccessToken: "synthetic-provider-token", metaBusinessId: "meta-direct:v1:123456" } });
  tenants.push(tenant.id);
  const user = await prisma.user.create({ data: { tenantId: tenant.id, name: "Connector owner", email: `${id}@example.test`, password: "not-a-real-password", role: "BUSINESS_ADMIN", status: "ACTIVE" } });
  const number = await prisma.wabaNumber.create({ data: { tenantId: tenant.id, wabaId: tenant.wabaId, phoneNumberId: tenant.wabaPhoneNumber!, isPrimary: true } });
  const key = await prisma.apiKey.create({ data: { tenantId: tenant.id, userId: user.id, keyHash: exactHash(id), name: "Isolated connector key", wabaNumberId: number.id } });
  const template = await prisma.whatsAppTemplate.create({ data: { tenantId: tenant.id, name: "paid_receipt", language: "en_US", category: "UTILITY",
    status: "APPROVED", metaTemplateId: `meta_${id}`, bodyText: "Invoice {{1}}", headerType: "NONE", templateType: "CUSTOM", buttons: [], variants: [] } });
  const contact = await prisma.contact.create({ data: { tenantId: tenant.id, phoneNumber: "+919876543210", name: "Synthetic opted-in recipient", optedInAt: new Date(), optInSource: "synthetic_fixture", tags: [] } });
  const actor = { tenantId: tenant.id, apiKeyId: key.id };
  const selection = { wabaNumberId: number.id, templateId: template.id, language: template.language };
  const remote = { data: [{ id: template.metaTemplateId, name: template.name, language: template.language, category: template.category,
    status: "APPROVED", parameter_format: "POSITIONAL", components: [{ type: "BODY", text: template.bodyText }] }] };
  const request = vi.fn<typeof fetch>(async () => Response.json(remote));
  let providerPosts = 0;
  const send = vi.fn(async (args: Parameters<typeof sendWhatsAppTemplate>[0]) => {
    await args.beforeProviderSend?.(); providerPosts++;
    return `wamid.${randomUUID()}`;
  });
  const noOp = vi.fn(async () => undefined);
  const api = createExactTemplateApi({ fetch: request, send, compliance: noOp, afford: noOp, throttle: noOp, recordSend: noOp, debit: noOp });
  const proof = await api.proof(actor, selection);
  const input: ExactTemplateSendInput = { ...selection, expectedRevision: proof.revision, expectedContentSha256: proof.contentSha256,
    clientEventId: `invoice:${id}`, expiresAt: new Date(Date.now() + 14 * 60_000).toISOString(), phoneNumber: contact.phoneNumber, bodyParams: ["INV-SYNTHETIC"] };
  return { tenant, user, number, key, template, contact, actor, selection, remote, request, send, noOp, api, proof, input, posts: () => providerPosts };
}

suite("Chair Manage exact API: real isolated PostgreSQL, injected provider", () => {
  beforeAll(() => {
    const parsed = new URL(url!);
    if (parsed.hostname !== "127.0.0.1" || parsed.port !== "5446" || !parsed.pathname.startsWith("/nexaflow_chairmanage_test_") || process.env.DATABASE_URL !== url) throw Error("Isolated Chair Manage database guard failed");
  });
  afterAll(async () => { await prisma.tenant.deleteMany({ where: { id: { in: tenants } } }); await prisma.$disconnect(); });
  it("returns a strict primary-number proof after current Meta approval, without credentials", async () => {
    const q = await fixture();
    expect(q.proof).toMatchObject({ contract: "NEXADLY_EXACT_TEMPLATE_V1", providerTenantId: q.tenant.id, apiKeyId: q.key.id, numberId: q.number.id, templateId: q.template.id, headerFormat: "NONE", footer: "", buttons: [] });
    expect(JSON.stringify(q.proof)).not.toContain("synthetic-provider-token");
    expect(q.request).toHaveBeenCalledWith(expect.stringContaining(`/${q.tenant.wabaId}/message_templates?name=paid_receipt`), expect.objectContaining({ method: "GET", redirect: "error" }));
  });
  it("submits one exact event, persists the accepted provider ID and returns duplicate without another send", async () => {
    const q = await fixture(), first = await q.api.send(q.actor, q.input), duplicate = await q.api.send(q.actor, q.input);
    expect(first).toMatchObject({ status: "ACCEPTED", duplicate: false, delivered: false });
    expect(duplicate).toMatchObject({ attemptId: first.attemptId, status: "ACCEPTED", duplicate: true, delivered: false });
    expect(q.posts()).toBe(1);
    const row = await prisma.apiTemplateSendAttempt.findUniqueOrThrow({ where: { id: first.attemptId } });
    expect(row.messageId).toBeTruthy(); expect(row.recipientHash).toBe(exactHash(q.contact.phoneNumber));
    expect(JSON.stringify(row)).not.toMatch(/synthetic-provider-token|INV-SYNTHETIC|not-a-real-password/);
  });
  it("serializes concurrent duplicate events before any provider I/O", async () => {
    const q = await fixture(); const results = await Promise.all([q.api.send(q.actor, q.input), q.api.send(q.actor, q.input), q.api.send(q.actor, q.input)]);
    expect(new Set(results.map(row => row.attemptId)).size).toBe(1); expect(q.posts()).toBe(1);
    expect(await prisma.apiTemplateSendAttempt.count({ where: { tenantId: q.tenant.id } })).toBe(1);
  });
  it("retains an uncertain attempt without replay after a lost provider response", async () => {
    const q = await fixture(); q.send.mockImplementation(async args => { await args.beforeProviderSend?.(); throw Error("synthetic lost response"); });
    expect(await q.api.send(q.actor, q.input)).toMatchObject({ status: "UNCERTAIN", delivered: false });
    expect(await q.api.send(q.actor, q.input)).toMatchObject({ status: "UNCERTAIN", duplicate: true }); expect(q.send).toHaveBeenCalledTimes(1);
  });
  it("refuses a reused event with changed recipient, values or expiry", async () => {
    const q = await fixture(); await q.api.send(q.actor, q.input);
    for (const change of [{ phoneNumber: "+919876543211" }, { bodyParams: ["DIFFERENT"] }, { expiresAt: new Date(Date.now() + 10_000).toISOString() }]) {
      await expect(q.api.send(q.actor, { ...q.input, ...change })).rejects.toMatchObject({ statusCode: 409 });
    }
    expect(q.posts()).toBe(1);
  });
  it("survives key revocation and rejects the same event under a replacement key", async () => {
    const q = await fixture(); const first = await q.api.send(q.actor, q.input);
    await prisma.apiKey.delete({ where: { id: q.key.id } });
    expect(await prisma.apiTemplateSendAttempt.findUnique({ where: { id: first.attemptId } })).not.toBeNull();
    const key = await prisma.apiKey.create({ data: { tenantId: q.tenant.id, userId: q.user.id, name: "Replacement", keyHash: exactHash(randomUUID()) } });
    const actor = { ...q.actor, apiKeyId: key.id }, proof = await q.api.proof(actor, q.selection);
    await expect(q.api.send(actor, { ...q.input, expectedRevision: proof.revision, expectedContentSha256: proof.contentSha256 })).rejects.toMatchObject({ statusCode: 409 });
    expect(q.posts()).toBe(1);
  });
  it.each(["opted_out", "no_consent"])("rejects recipient %s before reserving a send", async state => {
    const q = await fixture(); await prisma.contact.update({ where: { id: q.contact.id }, data: state === "opted_out" ? { optedOut: true } : { optedInAt: null } });
    await expect(q.api.send(q.actor, q.input)).rejects.toMatchObject({ statusCode: 403 }); expect(q.posts()).toBe(0);
    expect(await prisma.apiTemplateSendAttempt.count({ where: { tenantId: q.tenant.id } })).toBe(0);
  });
  it("rejects foreign numbers/templates and a demoted key owner", async () => {
    const a = await fixture(), b = await fixture();
    await expect(a.api.proof(a.actor, { ...a.selection, wabaNumberId: b.number.id })).rejects.toMatchObject({ statusCode: 403 });
    await expect(a.api.proof(a.actor, { ...a.selection, templateId: b.template.id })).rejects.toMatchObject({ statusCode: 409 });
    await prisma.user.update({ where: { id: a.user.id }, data: { role: "AGENT" } });
    await expect(a.api.send(a.actor, a.input)).rejects.toMatchObject({ statusCode: 403 }); expect(a.posts()).toBe(0);
  });
  it("rejects changed provider approval and local proof without a durable claim", async () => {
    const q = await fixture(); q.remote.data[0].status = "REJECTED";
    await expect(q.api.send(q.actor, q.input)).rejects.toMatchObject({ statusCode: 409 });
    await expect(q.api.send(q.actor, { ...q.input, expectedRevision: "changed" })).rejects.toMatchObject({ statusCode: 409 });
    expect(await prisma.apiTemplateSendAttempt.count({ where: { tenantId: q.tenant.id } })).toBe(0);
  });
  it("rechecks token/config changes after the Meta GET", async () => {
    const q = await fixture(); q.request.mockImplementationOnce(async () => { await prisma.tenant.update({ where: { id: q.tenant.id }, data: { wabaAccessToken: "synthetic-replacement-token" } }); return Response.json(q.remote); });
    await expect(q.api.send(q.actor, q.input)).rejects.toMatchObject({ statusCode: 409 }); expect(q.posts()).toBe(0);
  });
  it("runs the final consent guard after provider preparation without issuing a provider POST", async () => {
    const q = await fixture(); q.send.mockImplementationOnce(async args => { await prisma.contact.update({ where: { id: q.contact.id }, data: { optedOut: true } }); await args.beforeProviderSend?.(); throw Error("should not reach I/O"); });
    expect(await q.api.send(q.actor, q.input)).toMatchObject({ status: "CANCELLED", delivered: false });
    expect(q.posts()).toBe(0); expect(q.send).toHaveBeenCalledTimes(1);
  });
  it("rechecks Meta approval at the final provider boundary and cancels an externally changed template", async () => {
    const q = await fixture();
    q.send.mockImplementationOnce(async args => { q.remote.data[0].status = "REJECTED"; await args.beforeProviderSend?.(); throw Error("should not reach provider POST"); });
    expect(await q.api.send(q.actor, q.input)).toMatchObject({ status: "CANCELLED", delivered: false });
    expect(q.posts()).toBe(0);
    expect(await q.api.send(q.actor, q.input)).toMatchObject({ status: "CANCELLED", duplicate: true });
    expect(q.send).toHaveBeenCalledTimes(1);
  });
  it("rejects expired events and never claims an unsupported non-body template", async () => {
    const q = await fixture(); await expect(q.api.send(q.actor, { ...q.input, expiresAt: new Date(Date.now() - 1).toISOString() })).rejects.toMatchObject({ statusCode: 409 });
    await prisma.whatsAppTemplate.update({ where: { id: q.template.id }, data: { buttons: [{ type: "QUICK_REPLY", text: "Continue" }] } });
    await expect(q.api.proof(q.actor, q.selection)).rejects.toMatchObject({ statusCode: 409 }); expect(q.posts()).toBe(0);
  });
  it("emits correlation only for the persisted same-tenant/number/provider/recipient and explicit conversation", async () => {
    const q = await fixture(); const result = await q.api.send(q.actor, q.input), row = await prisma.apiTemplateSendAttempt.findUniqueOrThrow({ where: { id: result.attemptId } });
    const message = await prisma.message.findUniqueOrThrow({ where: { id: row.messageId! } });
    const input = { tenantId: q.tenant.id, wabaId: q.tenant.wabaId!, phoneNumberId: q.tenant.wabaPhoneNumber!, relatedProviderMessageId: row.metaMessageId!, conversationId: message.conversationId, phoneNumber: q.contact.phoneNumber };
    expect(await exactEventCorrelation(input)).toEqual({ contract: "NEXADLY_NUMBER_EVENT_V1", numberId: q.number.id, apiKeyId: q.key.id, clientEventId: q.input.clientEventId, relatedProviderMessageId: row.metaMessageId });
    for (const change of [{ tenantId: "other-tenant" }, { wabaId: "other-waba" }, { phoneNumberId: "other-number" }, { conversationId: "other-chat" }, { phoneNumber: "+919876543211" }]) expect(await exactEventCorrelation({ ...input, ...change })).toBeNull();
  });
  it.each(["chairmanage_salon", "chairmanage_restaurant"] as const)("installs %s drafts once and preserves edited/paused resources across replay", async provider => {
    const q = await fixture();
    const input = { tenantId: q.tenant.id, provider, starters: getCommerceStarterCatalog(provider), actor: { userId: q.user.id } };
    const first = await importCommerceStarters(input);
    expect(first.items.every(item => item.created)).toBe(true);
    const bot = first.items.find(item => item.kind === "chatbot")!, template = first.items.find(item => item.kind === "template")!;
    await prisma.chatbotFlow.update({ where: { id: bot.resourceId }, data: { name: "Owner-customized paused enquiry", isActive: false } });
    await prisma.whatsAppTemplate.update({ where: { id: template.resourceId }, data: { bodyText: "Owner-customized draft" } });
    const again = await importCommerceStarters(input);
    expect(again.items.every(item => !item.created)).toBe(true);
    expect(await prisma.chatbotFlow.findUnique({ where: { id: bot.resourceId } })).toMatchObject({ name: "Owner-customized paused enquiry", isActive: false, isPublished: false });
    expect(await prisma.whatsAppTemplate.findUnique({ where: { id: template.resourceId } })).toMatchObject({ bodyText: "Owner-customized draft", status: "DRAFT" });
    const forms = await prisma.whatsAppForm.findMany({ where: { tenantId: q.tenant.id } });
    expect(forms.length).toBeGreaterThan(0); expect(forms.every(form => form.status === "DRAFT" && !form.metaFlowId)).toBe(true);
    const other = await fixture(), separate = await importCommerceStarters({ ...input, tenantId: other.tenant.id, actor: { userId: other.user.id } });
    expect(separate.items.some(item => first.items.some(old => old.resourceId === item.resourceId))).toBe(false);
    expect(q.posts()).toBe(0);
  });
});
