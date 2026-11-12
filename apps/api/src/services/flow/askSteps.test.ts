import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  updateMany: vi.fn(),
  messageRun: vi.fn(),
  saveContactField: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({ prisma: { flowRun: { updateMany: mocks.updateMany } } }));
vi.mock("./nodes", () => ({ nodeRegistry: { MESSAGE: { run: mocks.messageRun } } }));
vi.mock("./actionNodes", () => ({ saveContactField: mocks.saveContactField }));

import { parseDate, readAnswerRules, validateAnswer } from "./askValidation";
import { decideAskReply, resumeAskRun } from "./askResume";
import type { FlowNode } from "./types";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.messageRun.mockResolvedValue({ nextNodeId: null });
  mocks.saveContactField.mockResolvedValue(true);
});

describe("validateAnswer", () => {
  it("checks each answer type", () => {
    expect(validateAnswer("  Pune ", { kind: "text" })).toEqual({ ok: true, value: "Pune" });
    expect(validateAnswer("ab", { kind: "text", minLength: 3 })).toMatchObject({ ok: false });
    expect(validateAnswer("₹1,500", { kind: "number", min: 100 })).toEqual({ ok: true, value: "1500" });
    expect(validateAnswer("12", { kind: "number", min: 100 })).toEqual({ ok: false, reason: "too_small" });
    expect(validateAnswer("ten", { kind: "number" })).toEqual({ ok: false, reason: "not_a_number" });
    expect(validateAnswer("A@B.co", { kind: "email" })).toEqual({ ok: true, value: "a@b.co" });
    expect(validateAnswer("a@b", { kind: "email" })).toMatchObject({ ok: false });
    expect(validateAnswer("+91 98100 00000", { kind: "phone" })).toEqual({ ok: true, value: "+919810000000" });
    expect(validateAnswer("123", { kind: "phone" })).toMatchObject({ ok: false });
    expect(validateAnswer("2", { kind: "choice", options: ["Haircut", "Spa"] })).toEqual({ ok: true, value: "Spa" });
    expect(validateAnswer("spa", { kind: "choice", options: ["Haircut", "Spa"] })).toEqual({ ok: true, value: "Spa" });
    expect(validateAnswer("massage", { kind: "choice", options: ["Haircut", "Spa"] })).toMatchObject({ ok: false });
    expect(validateAnswer("   ", { kind: "text" })).toEqual({ ok: false, reason: "empty" });
  });

  it("parses real dates only", () => {
    expect(parseDate("2026-11-12")).toBe("2026-11-12");
    expect(parseDate("12/11/2026")).toBe("2026-11-12");
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("tomorrow")).toBeNull();
  });

  it("reads rules with safe defaults", () => {
    expect(readAnswerRules({ answerType: "bogus" }).kind).toBe("text");
    expect(readAnswerRules({ answerType: "choice", options: [" A ", "", "B"] }).options).toEqual(["A", "B"]);
  });
});

const question: FlowNode = {
  id: "q", type: "ASK_QUESTION",
  config: { saveAs: "email", answerType: "email", retries: 1 },
  branches: { answered: "next", gave_up: "human" },
};

describe("decideAskReply", () => {
  it("saves a valid answer and follows answered", () => {
    const d = decideAskReply(question, {}, { text: "me@x.io" });
    expect(d).toMatchObject({ kind: "answered", nextNodeId: "next", vars: { email: "me@x.io", askOutcome: "answered" } });
  });
  it("retries, then gives up", () => {
    const first = decideAskReply(question, { askAttempts: 0 }, { text: "nope" });
    expect(first).toMatchObject({ kind: "retry", attempts: 1 });
    const second = decideAskReply(question, { askAttempts: 1 }, { text: "still nope" });
    expect(second).toMatchObject({ kind: "gave_up", nextNodeId: "human" });
  });
  it("accepts a shared pin for ASK_LOCATION", () => {
    const node: FlowNode = { id: "l", type: "ASK_LOCATION", config: { saveAs: "shop", retries: 0 }, next: "after" };
    const ok = decideAskReply(node, {}, { text: "", location: { latitude: 19.07, longitude: 72.87, name: "Office" } });
    expect(ok).toMatchObject({ kind: "answered", nextNodeId: "after", vars: { shop_latitude: 19.07, shop_longitude: 72.87, shop_address: "Office" } });
    expect(decideAskReply(node, {}, { text: "Mumbai" })).toMatchObject({ kind: "gave_up", nextNodeId: null });
  });
});

describe("resumeAskRun", () => {
  const run = {
    id: "run1", flowId: "f1", currentNodeId: "q", resumeAt: null,
    context: JSON.stringify({ askAttempts: 0 }), trail: JSON.stringify([{ nodeId: "q", result: { waiting: true } }]),
  };
  const base = { tenantId: "t1", contactId: "c1", conversationId: "conv1", run, receivedAt: new Date("2026-11-12T10:00:00Z") };

  it("keeps waiting and sends the retry message on a bad answer", async () => {
    const execute = vi.fn();
    const node = { ...question, config: { ...question.config, retryMessage: "Send a valid email, {{name}}" } };
    await expect(resumeAskRun({ ...base, node, text: "x", execute })).resolves.toBe(true);
    const call = mocks.updateMany.mock.calls[0][0];
    expect(call.where).toMatchObject({ id: "run1", tenantId: "t1", status: "WAITING", trail: run.trail });
    expect(call.data.status).toBeUndefined();
    expect(mocks.messageRun).toHaveBeenCalledWith(
      expect.objectContaining({ config: { text: "Send a valid email," } }),
      expect.objectContaining({ tenantId: "t1", conversationId: "conv1" }),
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it("moves on and saves the contact field on a valid answer", async () => {
    const execute = vi.fn().mockResolvedValue(undefined);
    const node = { ...question, config: { ...question.config, saveToContactField: "email" } };
    await resumeAskRun({ ...base, node, text: "me@x.io", execute });
    expect(mocks.saveContactField).toHaveBeenCalledWith("t1", "c1", "email", "me@x.io");
    expect(mocks.updateMany.mock.calls[0][0].data).toMatchObject({ status: "RUNNING", currentNodeId: "next", resumeAt: null });
    expect(execute).toHaveBeenCalledWith("run1");
    expect(mocks.messageRun).not.toHaveBeenCalled();
  });

  it("does nothing when another reply already claimed the run", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    const execute = vi.fn();
    await expect(resumeAskRun({ ...base, node: question, text: "me@x.io", execute })).resolves.toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });
});
