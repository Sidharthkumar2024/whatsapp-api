import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { FlowExecutionContext, FlowNode } from "./types";

// SEND_FORM chatbot node: sends a form, optionally parking the run to wait for
// the submission. sendFormMessage is mocked.

const mocks = vi.hoisted(() => ({ sendFormMessage: vi.fn() }));
vi.mock("../whatsappFormSend.service", () => ({ sendFormMessage: mocks.sendFormMessage }));

import { nodeRegistry } from "./nodes";

const handler = nodeRegistry.SEND_FORM;

function ctx(overrides: Partial<FlowExecutionContext> = {}): FlowExecutionContext {
  return {
    tenantId: "t1",
    flowId: "flow1",
    runId: "run1",
    contactId: "c1",
    conversationId: "conv1",
    vars: {},
    ...overrides,
  };
}

const node: FlowNode = { id: "n1", type: "SEND_FORM", config: { formId: "form1" }, next: "n2" };

beforeEach(() => {
  mocks.sendFormMessage.mockReset();
  mocks.sendFormMessage.mockResolvedValue({
    message: { id: "m1" },
    flowToken: "tok1",
    responseId: "r1",
    conversationId: "conv1",
  });
});

describe("SEND_FORM node", () => {
  it("is registered and appears in the palette", () => {
    expect(handler).toBeDefined();
    expect(handler.label).toBe("Send WhatsApp form");
  });

  it("sends and advances when not waiting", async () => {
    const result = await handler.run(node, ctx());
    expect(mocks.sendFormMessage).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", formId: "form1", flowRunId: undefined }),
    );
    expect(result.nextNodeId).toBe("n2");
    expect(result.waitForReply).toBeFalsy();
  });

  it("parks the run and stashes the flow token when waitForSubmission is set", async () => {
    const waitNode: FlowNode = {
      ...node,
      config: { formId: "form1", waitForSubmission: true },
    };
    const result = await handler.run(waitNode, ctx());
    expect(mocks.sendFormMessage).toHaveBeenCalledWith(
      expect.objectContaining({ flowRunId: "run1" }),
    );
    expect(result.waitForReply).toBe(true);
    expect(result.vars?.awaitingFormToken).toBe("tok1");
  });

  it("soft-skips (no crash) when the form send throws an ApiError", async () => {
    mocks.sendFormMessage.mockRejectedValue(
      new ApiError(ErrorCodes.BAD_REQUEST, 400, "Form is not published to WhatsApp yet"),
    );
    const result = await handler.run(node, ctx());
    expect(result.nextNodeId).toBe("n2");
    expect(result.trail?.skipped).toMatch(/not published/i);
  });

  it("soft-skips when there is no contact", async () => {
    const result = await handler.run(node, ctx({ contactId: null }));
    expect(mocks.sendFormMessage).not.toHaveBeenCalled();
    expect(result.trail?.skipped).toBe("no contactId");
  });
});
