import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listInboxApprovedTemplates, sendInboxApprovedTemplate, verifyTemplateOnMeta } from "./conversationTemplate.service";

const mocks = vi.hoisted(() => ({
  conversation: vi.fn(), template: vi.fn(), templates: vi.fn(), message: vi.fn(),
  verify: vi.fn(), send: vi.fn(), billing: vi.fn(), record: vi.fn(), compliance: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({
  ConversationChannel: { WHATSAPP: "WHATSAPP" },
  prisma: {
    conversation: { findFirst: mocks.conversation },
    whatsAppTemplate: { findFirst: mocks.template, findMany: mocks.templates },
    message: { create: mocks.message },
  },
}));
vi.mock("./compliance.service", () => ({ assertComplianceAllowed: mocks.compliance, ComplianceScope: { TEMPLATE: "TEMPLATE" } }));
vi.mock("./sendThrottle.service", () => ({ assertCanSend: vi.fn(), recordSend: mocks.record }));
vi.mock("./whatsapp.service", () => ({ sendWhatsAppTemplate: mocks.send }));
vi.mock("./whatsapp/metaBilling", () => ({ resolveWhatsAppMessageBilling: mocks.billing }));

const scope = { tenantId: "tenant-a", conversationId: "chat-a", actorUserId: "agent-a", actorRole: "AGENT" };
const template = { id: "template-a", metaTemplateId: "meta-template-a", name: "update", language: "en", category: "UTILITY", bodyText: "Your order is ready.", buttons: [] };
const buttons = [{ type: "QUICK_REPLY", text: "Confirm" }, { type: "QUICK_REPLY", text: "Need help" }];
const personalized = { ...template, id: "template-b", metaTemplateId: "meta-template-b", bodyText: "Hi {{1}}, order {{2}} is ready. Thanks, {{ 1 }}!", buttons };
const personalizedComponents = [{ type: "BODY", text: personalized.bodyText }, { type: "BUTTONS", buttons }];
const conversation = {
  id: scope.conversationId,
  tenantId: scope.tenantId,
  channel: "WHATSAPP",
  wabaNumberId: "number-a",
  wabaNumber: { tenantId: scope.tenantId, phoneNumberId: "phone-a", status: "ACTIVE" },
  tenant: { wabaId: "waba-a", wabaPhoneNumber: "phone-a", wabaAccessToken: "fixture-token", metaBusinessId: "meta-direct:v1:99999" },
  contact: { id: "contact-a", phoneNumber: "+12025550101", optedOut: false },
};

function metaTemplate(overrides = {}) {
  return { ...template, id: template.metaTemplateId, status: "APPROVED", components: [{ type: "BODY", text: template.bodyText }], ...overrides };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.verify);
  mocks.conversation.mockResolvedValue(conversation);
  mocks.template.mockResolvedValue(template);
  mocks.templates.mockResolvedValue([template]);
  mocks.verify.mockResolvedValue(Response.json({ data: [metaTemplate()] }));
  mocks.billing.mockResolvedValue({ metaBillingDirect: true });
  mocks.send.mockResolvedValue("wamid.fixture");
  mocks.message.mockResolvedValue({ id: "message-a" });
});

afterEach(() => vi.unstubAllGlobals());

describe("Exact API strict Meta proof read", () => {
  it("requires the exact template and rejects redirects at the fetch boundary", async () => {
    await expect(verifyTemplateOnMeta("waba-a", "fixture-token", template, { bodyParamsCount: 0, buttons: [] }, { strictResponse: true })).resolves.toBeUndefined();
    expect(mocks.verify).toHaveBeenCalledWith(expect.stringContaining("/waba-a/message_templates"), expect.objectContaining({ redirect: "error", signal: expect.any(AbortSignal) }));
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("holds oversized approval responses without submitting a message", async () => {
    mocks.verify.mockResolvedValueOnce(new Response("x".repeat(1024 * 1024 + 1)));
    await expect(verifyTemplateOnMeta("waba-a", "fixture-token", template, { bodyParamsCount: 0, buttons: [] }, { strictResponse: true })).rejects.toMatchObject({ statusCode: 502 });
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("Inbox approved templates", () => {
  it("lists eligible body-only and positional templates, excluding unsupported placeholders or buttons", async () => {
    mocks.templates.mockResolvedValue([
      template, personalized,
      { ...template, id: "named", bodyText: "Hi {{customer}}" },
      { ...template, id: "gap", bodyText: "Hi {{1}}, order {{3}} is ready" },
      { ...template, id: "zero-padded", bodyText: "Hi {{01}}" },
      { ...template, id: "mixed", buttons: [buttons[0], { type: "URL", text: "Website", url: "https://example.test" }] },
      { ...template, id: "dynamic-button", buttons: [{ type: "QUICK_REPLY", text: "Reply {{1}}" }] },
    ]);
    expect(await listInboxApprovedTemplates(scope)).toEqual([
      { id: template.id, name: template.name, category: template.category, language: template.language, bodyText: template.bodyText, bodyParamsCount: 0, buttons: [] },
      { id: personalized.id, name: personalized.name, category: personalized.category, language: personalized.language,
        bodyText: personalized.bodyText, bodyParamsCount: 2, buttons },
    ]);
    expect(mocks.conversation).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: scope.conversationId, tenantId: scope.tenantId, contact: { tenantId: scope.tenantId }, agentId: scope.actorUserId,
    } }));
    expect(mocks.templates).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: scope.tenantId, status: "APPROVED" }) }));
    expect(mocks.verify).not.toHaveBeenCalled();
  });

  it("verifies the matching approved template on the current WABA and sends using the verified phone", async () => {
    await sendInboxApprovedTemplate({ ...scope, templateId: template.id });
    expect(mocks.verify).toHaveBeenCalledWith(expect.stringContaining("/waba-a/message_templates?name=update"), expect.any(Object));
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: scope.tenantId, metaBillingDirect: true, phoneNumberId: "phone-a", to: "12025550101",
      templateName: template.name, languageCode: template.language, deliveryFee: { templateId: template.id, source: "MANUAL" },
    }));
    expect(mocks.message).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ conversationId: scope.conversationId, templateId: template.id, content: template.bodyText, metaMessageId: "wamid.fixture" }),
    }));
  });

  it("sends the normalized positional values and stores the actual content checked by compliance", async () => {
    mocks.template.mockResolvedValue(personalized);
    mocks.verify.mockResolvedValue(Response.json({ data: [metaTemplate({
      id: personalized.metaTemplateId, parameter_format: "POSITIONAL", components: personalizedComponents,
    })] }));

    await sendInboxApprovedTemplate({ ...scope, templateId: personalized.id, bodyParams: ["  Asha  ", "A-42"] });
    const content = "Hi Asha, order A-42 is ready. Thanks, Asha!";
    expect(mocks.compliance).toHaveBeenCalledWith(expect.objectContaining({ tenantId: scope.tenantId, refId: personalized.id, content }));
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: scope.tenantId, metaBillingDirect: true, phoneNumberId: "phone-a", accessToken: "fixture-token",
      templateName: personalized.name, languageCode: personalized.language, bodyParams: ["Asha", "A-42"],
      deliveryFee: { templateId: personalized.id, source: "MANUAL" },
    }));
    expect(mocks.send.mock.calls[0][0]).not.toHaveProperty("buttons");
    expect(mocks.message).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ templateId: personalized.id, content, inboxHumanReply: true }) }));
  });

  it.each([
    { bodyParams: undefined }, { bodyParams: ["Asha"] }, { bodyParams: ["Asha", "A-42", "extra"] },
    { bodyParams: ["Asha", " "] }, { bodyParams: ["Asha", "two\nlines"] }, { bodyParams: ["Asha", "x".repeat(1001)] },
  ])("rejects invalid positional values before contacting Meta (%j)", async (body) => {
    mocks.template.mockResolvedValue(personalized);
    await expect(sendInboxApprovedTemplate({ ...scope, templateId: personalized.id, ...body })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.compliance).not.toHaveBeenCalled();
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each([
    { parameter_format: "NAMED" },
    { components: [{ type: "BODY", text: "Different body" }, personalizedComponents[1]] },
    { components: [personalizedComponents[0], { type: "BUTTONS", buttons: [buttons[1], buttons[0]] }] },
    { components: [personalizedComponents[0], { type: "BUTTONS", buttons: [{ type: "URL", text: "Confirm" }, buttons[1]] }] },
    { components: [...personalizedComponents, { type: "FOOTER", text: "Unexpected footer" }] },
  ])("rejects changes to the template or ordered buttons on Meta (%j)", async (changes) => {
    mocks.template.mockResolvedValue(personalized);
    mocks.verify.mockResolvedValue(Response.json({ data: [metaTemplate({
      id: personalized.metaTemplateId, parameter_format: "POSITIONAL", components: personalizedComponents, ...changes,
    })] }));
    await expect(sendInboxApprovedTemplate({ ...scope, templateId: personalized.id, bodyParams: ["Asha", "A-42"] }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("refuses a same-named template with a different Meta ID", async () => {
    mocks.verify.mockResolvedValue(Response.json({ data: [metaTemplate({ id: "template-in-another-waba" })] }));
    await expect(sendInboxApprovedTemplate({ ...scope, templateId: template.id })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("refuses a disabled, secondary or opted-out chat without calling Meta", async () => {
    for (const changes of [
      { wabaNumber: { ...conversation.wabaNumber, status: "DISABLED" } },
      { wabaNumber: { ...conversation.wabaNumber, phoneNumberId: "secondary" } },
      { contact: { ...conversation.contact, optedOut: true } },
    ]) {
      mocks.conversation.mockResolvedValue({ ...conversation, ...changes });
      await expect(listInboxApprovedTemplates(scope)).resolves.toEqual([]);
      await expect(sendInboxApprovedTemplate({ ...scope, templateId: template.id })).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("keeps the legacy empty array for a manually saved connection", async () => {
    mocks.conversation.mockResolvedValue({ ...conversation, tenant: { ...conversation.tenant, metaBusinessId: null } });
    await expect(listInboxApprovedTemplates(scope)).resolves.toEqual([]);
    expect(mocks.templates).not.toHaveBeenCalled();
  });

  it.each([
    [{ tenant: { ...conversation.tenant, metaBusinessId: null } }, /verified primary WhatsApp connection.*Connect now.*manual token/s],
    [{ contact: { ...conversation.contact, optedOut: true } }, /opted out/i],
    [{ wabaNumber: { ...conversation.wabaNumber, phoneNumberId: "secondary" } }, /active primary WhatsApp number/i],
    [{ channel: "INSTAGRAM" }, /WhatsApp conversation/i],
  ])("explains an unavailable template connection without weakening send gates (%j)", async (changes, message) => {
    mocks.conversation.mockResolvedValue({ ...conversation, ...changes });
    await expect(listInboxApprovedTemplates(scope, { explainUnavailable: true }))
      .rejects.toMatchObject({ statusCode: 409, message });
    await expect(sendInboxApprovedTemplate({ ...scope, templateId: template.id }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.templates).not.toHaveBeenCalled();
    expect(mocks.verify).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("retains the actual empty list when a verified connection has no supported templates", async () => {
    mocks.templates.mockResolvedValue([]);
    await expect(listInboxApprovedTemplates(scope, { explainUnavailable: true })).resolves.toEqual([]);
    expect(mocks.templates).toHaveBeenCalledOnce();
  });

  it("refuses an Agent send if the conversation is reassigned during Meta verification", async () => {
    mocks.conversation.mockResolvedValueOnce(conversation).mockResolvedValueOnce(null);
    await expect(sendInboxApprovedTemplate({ ...scope, templateId: template.id })).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("refuses a send if the contact opts out or the saved Meta token changes during verification", async () => {
    for (const changes of [
      { contact: { ...conversation.contact, optedOut: true } },
      { tenant: { ...conversation.tenant, wabaAccessToken: "rotated-token" } },
    ]) {
      mocks.conversation.mockResolvedValueOnce(conversation).mockResolvedValueOnce({ ...conversation, ...changes });
      mocks.verify.mockResolvedValueOnce(Response.json({ data: [metaTemplate()] }));
      await expect(sendInboxApprovedTemplate({ ...scope, templateId: template.id })).rejects.toMatchObject({ statusCode: 409 });
    }
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
