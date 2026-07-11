import { describe, expect, it } from "vitest";
import { extractInboundReply } from "./inboundReply";

describe("extractInboundReply", () => {
  it("uses typed text body", () => {
    expect(
      extractInboundReply({ type: "text", text: { body: "hello" } }),
    ).toEqual({ flowReplyText: "hello", inboundBody: "hello" });
  });

  it("uses button_reply id for the flow, title for the log", () => {
    const r = extractInboundReply({
      type: "interactive",
      interactive: {
        type: "button_reply",
        button_reply: { id: "yes", title: "Yes" },
      },
    });
    expect(r.flowReplyText).toBe("yes");
    expect(r.inboundBody).toBe("Yes");
  });

  it("uses list_reply id for the flow", () => {
    const r = extractInboundReply({
      type: "interactive",
      interactive: {
        type: "list_reply",
        list_reply: { id: "opt_a", title: "Option A" },
      },
    });
    expect(r.flowReplyText).toBe("opt_a");
    expect(r.inboundBody).toBe("Option A");
  });

  it("falls back to a legacy template button payload", () => {
    const r = extractInboundReply({
      type: "button",
      button: { payload: "p1", text: "Buy" },
    });
    expect(r.flowReplyText).toBe("p1");
    expect(r.inboundBody).toBe("Buy");
  });

  it("has no flow text but a typed body for unsupported types", () => {
    const r = extractInboundReply({ type: "image" });
    expect(r.flowReplyText).toBeUndefined();
    expect(r.inboundBody).toBe("[image]");
  });

  it("does not route a form (nfm_reply) submission into the flow engine", () => {
    const r = extractInboundReply({
      type: "interactive",
      interactive: {
        type: "nfm_reply",
        nfm_reply: { name: "flow", body: "Sent", response_json: "{\"flow_token\":\"t1\"}" },
      },
    });
    // Form submissions are handled by the dedicated form-response path, so the
    // flow engine must see no routable reply text.
    expect(r.flowReplyText).toBeUndefined();
    expect(r.inboundBody).toBe("Sent");
  });
});
