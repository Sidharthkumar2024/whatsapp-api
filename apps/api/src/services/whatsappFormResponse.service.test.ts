import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@nexaflow/db";
import type { FormQuestion } from "./whatsappForm.service";

// Slice 2: inbound WhatsApp Form (nfm_reply) handling. Pure helpers are tested
// directly; persistence and follow-up run against mocked
// prisma + collaborators.

const mocks = vi.hoisted(() => ({
  responseFindUnique: vi.fn(),
  responseUpdateMany: vi.fn(),
  responseFindMany: vi.fn(),
  responseCount: vi.fn(),
  formFindFirst: vi.fn(),
  contactFindMany: vi.fn(),
  contactFindFirst: vi.fn(),
  contactUpdateMany: vi.fn(),
  recipient: vi.fn(),
  attributeFindMany: vi.fn(),
  transaction: vi.fn(),
  flowRunFindFirst: vi.fn(),
  flowRunUpdateMany: vi.fn(),
  chatbotFlowFindFirst: vi.fn(),
  chatbotFlowVersionFindUnique: vi.fn(),
  emitToTenant: vi.fn(),
  emitWebhookEvent: vi.fn(),
  dispatchFlowTriggers: vi.fn(),
  executeFlowRun: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexaflow/db")>()),
  prisma: {
    $transaction: mocks.transaction,
    whatsAppFormResponse: {
      findUnique: mocks.responseFindUnique,
      updateMany: mocks.responseUpdateMany,
      findMany: mocks.responseFindMany,
      count: mocks.responseCount,
    },
    whatsAppForm: { findFirst: mocks.formFindFirst },
    conversation: { findFirst: mocks.recipient },
    contact: { findMany: mocks.contactFindMany },
    flowRun: {
      findFirst: mocks.flowRunFindFirst,
      updateMany: mocks.flowRunUpdateMany,
    },
    chatbotFlow: { findFirst: mocks.chatbotFlowFindFirst },
    chatbotFlowVersion: { findUnique: mocks.chatbotFlowVersionFindUnique },
  },
}));
vi.mock("../lib/realtime", () => ({ emitToTenant: mocks.emitToTenant }));
vi.mock("./webhook.service", () => ({ emitWebhookEvent: mocks.emitWebhookEvent }));
vi.mock("./flow/engine", () => ({ executeFlowRun: mocks.executeFlowRun }));
vi.mock("./flow/flowTrigger.service", () => ({ dispatchFlowTriggers: mocks.dispatchFlowTriggers }));

import {
  parseNfmReply,
  resolveAnswers,
  answersByLabel,
  persistFormSubmission,
} from "./whatsappFormResponse.service";

const QUESTIONS: FormQuestion[] = [
  { id: "q1", type: "SHORT_ANSWER", label: "Name", required: true },
  { id: "q2", type: "MULTIPLE_CHOICE", label: "Plan", required: true, options: ["Basic", "Pro", "Max"] },
  { id: "q3", type: "CHECKBOXES", label: "Addons", required: false, options: ["SMS", "Email", "Voice"] },
  { id: "q4", type: "CAPTION", label: "Thanks!", required: false },
];

beforeEach(() => {
  Object.values(mocks).forEach((m) => (m as ReturnType<typeof vi.fn>).mockReset());
  mocks.emitWebhookEvent.mockResolvedValue(undefined);
  mocks.recipient.mockResolvedValue({ id: "conv1" });
});

describe("parseNfmReply", () => {
  it("extracts the flow_token and remaining fields", () => {
    const { flowToken, fields } = parseNfmReply(
      JSON.stringify({ flow_token: "tok1", q_q1: "Sid", q_q2: "1" }),
    );
    expect(flowToken).toBe("tok1");
    expect(fields).toEqual({ q_q1: "Sid", q_q2: "1" });
  });

  it("returns null token on malformed JSON", () => {
    expect(parseNfmReply("{not json")).toEqual({ flowToken: null, fields: {} });
  });

  it("returns null token when flow_token is absent", () => {
    const { flowToken } = parseNfmReply(JSON.stringify({ q_q1: "x" }));
    expect(flowToken).toBeNull();
  });
});

describe("resolveAnswers", () => {
  it("maps choice indices to option labels and skips captions", () => {
    const answers = resolveAnswers(QUESTIONS, {
      q_q1: "Sid",
      q_q2: "1", // Pro
      q_q3: ["0", "2"], // SMS, Voice
      q_q4: "ignored",
    });
    expect(answers.q1).toEqual({ label: "Name", value: "Sid" });
    expect(answers.q2).toEqual({ label: "Plan", value: "Pro" });
    expect(answers.q3).toEqual({ label: "Addons", value: ["SMS", "Voice"] });
    expect(answers.q4).toBeUndefined(); // CAPTION never collected
  });

  it("passes through raw value when an index is out of range", () => {
    const answers = resolveAnswers(QUESTIONS, { q_q2: "9" });
    expect(answers.q2.value).toBe("9");
  });
});

describe("answersByLabel", () => {
  it("flattens to a label→value map", () => {
    expect(
      answersByLabel({
        q1: { label: "Name", value: "Sid" },
        q2: { label: "Plan", value: "Pro" },
      }),
    ).toEqual({ Name: "Sid", Plan: "Pro" });
  });
});

describe("persistFormSubmission", () => {
  const RESPONSE_JSON = JSON.stringify({ flow_token: "tok1", q_q1: "Sid", q_q2: "1" });
  const webhook = { tenantId: "t1", sender: "919812345678", receivingPhoneNumberId: "meta-number-a", responseJson: RESPONSE_JSON };
  const sent = { id: "r1", tenantId: "t1", formId: "f1", contactId: "c1", conversationId: "conv1", status: "SENT" };

  async function handleFormSubmission(input = webhook) {
    const notify = await persistFormSubmission(input);
    await notify?.();
  }

  it("ignores a submission whose token has no row", async () => {
    mocks.responseFindUnique.mockResolvedValue(null);
    await handleFormSubmission();
    expect(mocks.responseUpdateMany).not.toHaveBeenCalled();
  });

  it("ignores a token that belongs to another tenant", async () => {
    mocks.responseFindUnique.mockResolvedValue(null);
    await handleFormSubmission();
    expect(mocks.responseFindUnique).toHaveBeenCalledWith({ where: { flowToken: "tok1", tenantId: "t1" } });
    expect(mocks.responseUpdateMany).not.toHaveBeenCalled();
  });

  it("binds the token to the original contact, receiving phone, and tenant", async () => {
    mocks.responseFindUnique.mockResolvedValue(sent);
    mocks.recipient.mockResolvedValue(null);
    await handleFormSubmission({ ...webhook, sender: "919876543210", receivingPhoneNumberId: "wrong-number" });
    expect(mocks.recipient).toHaveBeenCalledWith({
      where: {
        id: "conv1", tenantId: "t1", contactId: "c1", channel: "WHATSAPP",
        contact: { tenantId: "t1", phoneNumber: "+919876543210" },
        OR: [
          { wabaNumber: { tenantId: "t1", phoneNumberId: "wrong-number" } },
          { wabaNumberId: null, tenant: { wabaPhoneNumber: "wrong-number" } },
        ],
      },
      select: { id: true },
    });
    expect(mocks.responseUpdateMany).not.toHaveBeenCalled();
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
  });

  it("stores resolved answers on the first (SENT→SUBMITTED) claim", async () => {
    mocks.responseFindUnique.mockResolvedValue({
      id: "r1",
      tenantId: "t1",
      formId: "f1",
      contactId: "c1",
      conversationId: "conv1",
      flowRunId: null,
    });
    mocks.formFindFirst.mockResolvedValue({ questions: QUESTIONS });
    mocks.responseUpdateMany.mockResolvedValue({ count: 1 });

    const notify = await persistFormSubmission(webhook);
    expect(mocks.emitWebhookEvent).not.toHaveBeenCalled();
    await notify?.();

    const call = mocks.responseUpdateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "r1", tenantId: "t1", status: "SENT" });
    expect(call.data.status).toBe("SUBMITTED");
    expect(call.data.answers.q2).toEqual({ label: "Plan", value: "Pro" });
    expect(mocks.emitToTenant).toHaveBeenCalledWith("t1", "form:submitted", expect.any(Object));
    expect(mocks.emitWebhookEvent).toHaveBeenCalledWith("t1", "FORM_SUBMITTED", expect.any(Object));
    expect(mocks.dispatchFlowTriggers).toHaveBeenCalledWith({
      tenantId: "t1",
      trigger: "form_submitted",
      contactId: "c1",
      conversationId: "conv1",
      initialVars: { formId: "f1", formResponseId: "r1", formAnswers: { Name: "Sid", Plan: "Pro" } },
    });
  });

  function mappedSubmissionFixture() {
    const submitted = JSON.stringify({ flow_token: "tok1", q_q1: "  Sid  ", q_q2: "1", q_q5: "0x99", q_q6: "0", q_q7: "ignored" });
    const input = { ...webhook, responseJson: submitted };
    mocks.responseFindUnique.mockResolvedValue({ id: "r1", tenantId: "t1", formId: "f1", contactId: "c1", conversationId: "conv1" });
    mocks.formFindFirst.mockResolvedValue({
      status: "PUBLISHED", metaFlowId: "meta-f1", questions: { screens: [
        { id: "CONTACT", title: "Contact", questions: [
          { ...QUESTIONS[0], contactAttributeId: "field-name" },
          { ...QUESTIONS[1], contactAttributeId: "field-plan" },
        ] },
        { id: "DETAILS", title: "Details", questions: [
          { id: "q5", type: "NUMBER", label: "Amount", contactAttributeId: "field-amount" },
          { id: "q6", type: "DROPDOWN", label: "Consent preference", options: ["False", "True"], contactAttributeId: "field-preference" },
          { id: "q7", type: "SHORT_ANSWER", label: "Deleted or foreign", contactAttributeId: "field-missing" },
        ] },
      ] },
    });
    mocks.transaction.mockImplementation(async (fn) => fn({
      whatsAppFormResponse: { updateMany: mocks.responseUpdateMany },
      customAttribute: { findMany: mocks.attributeFindMany },
      contact: { findFirst: mocks.contactFindFirst, updateMany: mocks.contactUpdateMany },
    }));
    mocks.responseUpdateMany.mockResolvedValue({ count: 1 });
    mocks.attributeFindMany.mockResolvedValue([
      { id: "field-name", key: "display_name", type: "TEXT", options: [] },
      { id: "field-plan", key: "requested_plan", type: "LIST", options: ["PRO"] },
      { id: "field-amount", key: "quoted_amount", type: "NUMBER", options: [] },
      { id: "field-preference", key: "preference", type: "CHECKBOX", options: [] },
    ]);
    mocks.contactFindFirst.mockResolvedValue({ customFields: JSON.stringify({ retained: "original", quoted_amount: 5 }) });
    return input;
  }

  it("merges mapped answers once into the recipient's custom fields and keeps invalid or unknown answers out", async () => {
    const input = mappedSubmissionFixture();
    mocks.responseUpdateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await handleFormSubmission(input);
    await handleFormSubmission(input);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.attributeFindMany).toHaveBeenCalledTimes(1);
    expect(mocks.attributeFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "t1", appliesTo: "CONTACT", id: { in: ["field-name", "field-plan", "field-amount", "field-preference", "field-missing"] } },
    }));
    expect(mocks.contactUpdateMany).toHaveBeenCalledTimes(1);
    expect(mocks.contactUpdateMany).toHaveBeenCalledWith({
      where: { id: "c1", tenantId: "t1" },
      data: { customFields: JSON.stringify({ retained: "original", quoted_amount: 5, display_name: "Sid", requested_plan: "PRO", preference: false }) },
    });
    expect(mocks.emitWebhookEvent).toHaveBeenCalledTimes(1);
  });

  it("leaves unbound legacy tokens untouched when the original recipient cannot be verified", async () => {
    const input = mappedSubmissionFixture();
    mocks.responseFindUnique.mockResolvedValue({ ...sent, conversationId: null });
    await handleFormSubmission(input);
    expect(mocks.responseUpdateMany).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.contactUpdateMany).not.toHaveBeenCalled();
  });

  it("retries serialization conflicts before emitting a mapped submission", async () => {
    const input = mappedSubmissionFixture();
    mocks.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Write conflict", { code: "P2034", clientVersion: "test" }));
    await handleFormSubmission(input);
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.contactUpdateMany).toHaveBeenCalledTimes(1);
    expect(mocks.emitWebhookEvent).toHaveBeenCalledTimes(1);
  });

  it("is idempotent — a replay (claim count 0) emits nothing", async () => {
    mocks.responseFindUnique.mockResolvedValue({
      id: "r1",
      tenantId: "t1",
      formId: "f1",
      contactId: "c1",
      conversationId: "conv1",
      flowRunId: null,
    });
    mocks.formFindFirst.mockResolvedValue({ questions: QUESTIONS });
    mocks.responseUpdateMany.mockResolvedValue({ count: 0 });

    await handleFormSubmission();

    expect(mocks.emitToTenant).not.toHaveBeenCalled();
    expect(mocks.emitWebhookEvent).not.toHaveBeenCalled();
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
  });

  it("resolves answers from all saved screens", async () => {
    mocks.responseFindUnique.mockResolvedValue(sent);
    mocks.formFindFirst.mockResolvedValue({ questions: { screens: [
      { id: "CONTACT", title: "Contact", questions: [QUESTIONS[0]] },
      { id: "PLAN", title: "Plan", questions: [QUESTIONS[1]] },
    ] } });
    mocks.responseUpdateMany.mockResolvedValue({ count: 1 });
    await handleFormSubmission();
    expect(mocks.responseUpdateMany.mock.calls[0][0].data.answers).toMatchObject({
      q1: { label: "Name", value: "Sid" },
      q2: { label: "Plan", value: "Pro" },
    });
  });

  it("resumes only the waiting SEND_FORM run for a chatbot submission", async () => {
    mocks.responseFindUnique.mockResolvedValue({
      id: "r1",
      tenantId: "t1",
      formId: "f1",
      contactId: "c1",
      conversationId: "conv1",
      flowRunId: "run1",
    });
    mocks.formFindFirst.mockResolvedValue({ questions: QUESTIONS });
    mocks.responseUpdateMany.mockResolvedValue({ count: 1 });
    mocks.flowRunFindFirst.mockResolvedValue({
      id: "run1",
      currentNodeId: "n1",
      flowId: "flow1",
      context: "{}",
    });
    mocks.chatbotFlowFindFirst.mockResolvedValue({
      nodes: JSON.stringify([{ id: "n1", type: "SEND_FORM", next: "n2" }]),
    });
    mocks.flowRunUpdateMany.mockResolvedValue({ count: 1 });

    await handleFormSubmission();

    const claim = mocks.flowRunUpdateMany.mock.calls[0][0];
    expect(claim.where).toEqual({ id: "run1", tenantId: "t1", status: "WAITING", currentNodeId: "n1", context: "{}" });
    expect(claim.data.status).toBe("RUNNING");
    expect(claim.data.currentNodeId).toBe("n2");
    const ctx = JSON.parse(claim.data.context);
    expect(ctx.formSubmitted).toBe(true);
    expect(ctx.formAnswers).toEqual({ Name: "Sid", Plan: "Pro" });
    expect(mocks.executeFlowRun).toHaveBeenCalledWith("run1");
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
    expect(mocks.emitWebhookEvent).toHaveBeenCalledWith("t1", "FORM_SUBMITTED", expect.any(Object));
  });

  it("finishes a terminal form using the run's pinned chatbot version", async () => {
    mocks.responseFindUnique.mockResolvedValue({ ...sent, flowRunId: "run1" });
    mocks.formFindFirst.mockResolvedValue({ questions: QUESTIONS });
    mocks.responseUpdateMany.mockResolvedValue({ count: 1 });
    mocks.flowRunFindFirst.mockResolvedValue({ id: "run1", currentNodeId: "n1", flowId: "flow1", flowVersion: 2, context: "{}" });
    mocks.chatbotFlowVersionFindUnique.mockResolvedValue({ nodes: JSON.stringify([{ id: "n1", type: "SEND_FORM" }]) });
    mocks.flowRunUpdateMany.mockResolvedValue({ count: 1 });

    await handleFormSubmission();

    expect(mocks.chatbotFlowVersionFindUnique).toHaveBeenCalledWith({ where: { tenantId_flowId_version: { tenantId: "t1", flowId: "flow1", version: 2 } } });
    expect(mocks.chatbotFlowFindFirst).not.toHaveBeenCalled();
    expect(mocks.flowRunUpdateMany.mock.calls[0][0].data).toMatchObject({ status: "COMPLETED", currentNodeId: null });
    expect(mocks.executeFlowRun).not.toHaveBeenCalled();
  });

  it("does not resume when the parked node isn't a SEND_FORM node", async () => {
    mocks.responseFindUnique.mockResolvedValue({
      id: "r1",
      tenantId: "t1",
      formId: "f1",
      contactId: "c1",
      conversationId: "conv1",
      flowRunId: "run1",
    });
    mocks.formFindFirst.mockResolvedValue({ questions: QUESTIONS });
    mocks.responseUpdateMany.mockResolvedValue({ count: 1 });
    mocks.flowRunFindFirst.mockResolvedValue({
      id: "run1",
      currentNodeId: "n1",
      flowId: "flow1",
      context: "{}",
    });
    mocks.chatbotFlowFindFirst.mockResolvedValue({
      nodes: JSON.stringify([{ id: "n1", type: "WAIT_FOR_REPLY", next: "n2" }]),
    });

    await handleFormSubmission();

    expect(mocks.flowRunUpdateMany).not.toHaveBeenCalled();
    expect(mocks.executeFlowRun).not.toHaveBeenCalled();
  });
});
