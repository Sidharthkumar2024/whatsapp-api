import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FormQuestion } from "./whatsappForm.service";

// Slice 2: inbound WhatsApp Form (nfm_reply) handling. Pure helpers are tested
// directly; handleFormSubmission / resumeFormWaitingRun run against mocked
// prisma + collaborators.

const mocks = vi.hoisted(() => ({
  responseFindUnique: vi.fn(),
  responseUpdateMany: vi.fn(),
  responseFindMany: vi.fn(),
  responseCount: vi.fn(),
  formFindFirst: vi.fn(),
  contactFindMany: vi.fn(),
  flowRunFindFirst: vi.fn(),
  flowRunUpdateMany: vi.fn(),
  chatbotFlowFindFirst: vi.fn(),
  chatbotFlowVersionFindUnique: vi.fn(),
  emitToTenant: vi.fn(),
  emitWebhookEvent: vi.fn(),
  dispatchFlowTriggers: vi.fn(),
  executeFlowRun: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    whatsAppFormResponse: {
      findUnique: mocks.responseFindUnique,
      updateMany: mocks.responseUpdateMany,
      findMany: mocks.responseFindMany,
      count: mocks.responseCount,
    },
    whatsAppForm: { findFirst: mocks.formFindFirst },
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
  handleFormSubmission,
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

describe("handleFormSubmission", () => {
  const RESPONSE_JSON = JSON.stringify({ flow_token: "tok1", q_q1: "Sid", q_q2: "1" });

  it("ignores a submission whose token has no row", async () => {
    mocks.responseFindUnique.mockResolvedValue(null);
    await handleFormSubmission({ tenantId: "t1", responseJson: RESPONSE_JSON });
    expect(mocks.responseUpdateMany).not.toHaveBeenCalled();
  });

  it("ignores a token that belongs to another tenant", async () => {
    mocks.responseFindUnique.mockResolvedValue({ id: "r1", tenantId: "t2", formId: "f1" });
    await handleFormSubmission({ tenantId: "t1", responseJson: RESPONSE_JSON });
    expect(mocks.responseUpdateMany).not.toHaveBeenCalled();
  });

  it("ignores a token presented by another contact in the same tenant", async () => {
    mocks.responseFindUnique.mockResolvedValue({ id: "r1", tenantId: "t1", formId: "f1", contactId: "c1" });
    await handleFormSubmission({ tenantId: "t1", contactId: "c2", responseJson: RESPONSE_JSON });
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

    await handleFormSubmission({ tenantId: "t1", responseJson: RESPONSE_JSON });

    const call = mocks.responseUpdateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "r1", status: "SENT" });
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

  it("is idempotent — a replay (claim count 0) emits nothing", async () => {
    mocks.responseFindUnique.mockResolvedValue({
      id: "r1",
      tenantId: "t1",
      formId: "f1",
      flowRunId: null,
    });
    mocks.formFindFirst.mockResolvedValue({ questions: QUESTIONS });
    mocks.responseUpdateMany.mockResolvedValue({ count: 0 });

    await handleFormSubmission({ tenantId: "t1", responseJson: RESPONSE_JSON });

    expect(mocks.emitToTenant).not.toHaveBeenCalled();
    expect(mocks.emitWebhookEvent).not.toHaveBeenCalled();
    expect(mocks.dispatchFlowTriggers).not.toHaveBeenCalled();
  });

  it("resolves answers from all saved screens", async () => {
    mocks.responseFindUnique.mockResolvedValue({ id: "r1", tenantId: "t1", formId: "f1", contactId: "c1" });
    mocks.formFindFirst.mockResolvedValue({ questions: { screens: [
      { id: "CONTACT", title: "Contact", questions: [QUESTIONS[0]] },
      { id: "PLAN", title: "Plan", questions: [QUESTIONS[1]] },
    ] } });
    mocks.responseUpdateMany.mockResolvedValue({ count: 1 });
    await handleFormSubmission({ tenantId: "t1", responseJson: RESPONSE_JSON });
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

    await handleFormSubmission({ tenantId: "t1", responseJson: RESPONSE_JSON });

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
    mocks.responseFindUnique.mockResolvedValue({ id: "r1", tenantId: "t1", formId: "f1", flowRunId: "run1" });
    mocks.formFindFirst.mockResolvedValue({ questions: QUESTIONS });
    mocks.responseUpdateMany.mockResolvedValue({ count: 1 });
    mocks.flowRunFindFirst.mockResolvedValue({ id: "run1", currentNodeId: "n1", flowId: "flow1", flowVersion: 2, context: "{}" });
    mocks.chatbotFlowVersionFindUnique.mockResolvedValue({ nodes: JSON.stringify([{ id: "n1", type: "SEND_FORM" }]) });
    mocks.flowRunUpdateMany.mockResolvedValue({ count: 1 });

    await handleFormSubmission({ tenantId: "t1", responseJson: RESPONSE_JSON });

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

    await handleFormSubmission({ tenantId: "t1", responseJson: RESPONSE_JSON });

    expect(mocks.flowRunUpdateMany).not.toHaveBeenCalled();
    expect(mocks.executeFlowRun).not.toHaveBeenCalled();
  });
});
