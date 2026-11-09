import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listInboxApprovedTemplates, sendInboxApprovedTemplate } from "./conversationTemplate.service";

const mocks = vi.hoisted(() => ({
  conversation: vi.fn(), template: vi.fn(), templates: vi.fn(), message: vi.fn(),
  verify: vi.fn(), send: vi.fn(), billing: vi.fn(), record: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({
  ConversationChannel: { WHATSAPP: "WHATSAPP" },
  prisma: {
    conversation: { findFirst: mocks.conversation },
    whatsAppTemplate: { findFirst: mocks.template, findMany: mocks.templates },
    message: { create: mocks.message },
  },
}));
vi.mock("./compliance.service", () => ({ assertComplianceAllowed: vi.fn(), ComplianceScope: { TEMPLATE: "TEMPLATE" } }));
vi.mock("./sendThrottle.service", () => ({ assertCanSend: vi.fn(), recordSend: mocks.record }));
vi.mock("./whatsapp.service", () => ({ sendWhatsAppTemplate: mocks.send }));
vi.mock("./whatsapp/metaBilling", () => ({ resolveWhatsAppMessageBilling: mocks.billing }));

const scope = { tenantId: "tenant-a", conversationId: "chat-a", actorUserId: "agent-a", actorRole: "AGENT" };
const template = { id: "template-a", metaTemplateId: "meta-template-a", name: "update", language: "en", category: "UTILITY", bodyText: "Your order is ready.", buttons: [] };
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

describe("Inbox approved templates", () => {
  it("lists only static eligible templates within the actor's assigned chat and workspace", async () => {
    mocks.templates.mockResolvedValue([template, { ...template, id: "variables", bodyText: "Order {{1}}" }]);
    expect(await listInboxApprovedTemplates(scope)).toEqual([{
      id: template.id, name: template.name, category: template.category, language: template.language, bodyText: template.bodyText,
    }]);
    expect(mocks.conversation).toHaveBeenCalledWith(expect.objectContaining({ where: { id: scope.conversationId, tenantId: scope.tenantId, agentId: scope.actorUserId } }));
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

  it("refuses an Agent send if the conversation is reassigned during Meta verification", async () => {
    mocks.conversation.mockResolvedValueOnce(conversation).mockResolvedValueOnce(null);
    await expect(sendInboxApprovedTemplate({ ...scope, templateId: template.id })).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
