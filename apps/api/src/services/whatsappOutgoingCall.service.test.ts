import { describe, expect, it } from "vitest";
import { readCallPermission } from "./whatsappOutgoingCall.service";
import { extractInboundReply } from "./flow/inboundReply";

const actions = (start: boolean, ask: boolean) => [{ action_name: "start_call", can_perform_action: start }, { action_name: "send_call_permission_request", can_perform_action: ask }];
describe("readCallPermission", () => {
  it("allows a call and shows when a temporary permission ends, under either field name", () => {
    for (const field of ["expiration", "expiration_time"]) {
      expect(readCallPermission({ permission: { status: "temporary", [field]: 1800000000 }, actions: actions(true, false) })).toMatchObject({ canCall: true, canAsk: false, expiresAt: "2027-01-15T08:00:00.000Z" });
    }
  });
  it("offers to ask only when calling is not possible", () => {
    expect(readCallPermission({ permission: { status: "no_permission" }, actions: actions(false, true) })).toMatchObject({ canCall: false, canAsk: true });
    expect(readCallPermission({ permission: { status: "temporary" }, actions: actions(false, false) }).message).toMatch(/limit/);
  });
  it("treats anything unclear as not allowed", () => {
    for (const value of [null, "x", {}, { permission: { status: "permanent" } }, { actions: "start_call" }]) expect(readCallPermission(value)).toMatchObject({ canCall: false, canAsk: false });
  });
});
describe("call permission replies", () => {
  const reply = (call_permission_reply: object) => extractInboundReply({ type: "interactive", interactive: { type: "call_permission_reply", call_permission_reply } });
  it("is a note in the chat and never a chatbot reply", () => {
    expect(reply({ response: "accept", expiration_timestamp: "1800000000" })).toEqual({ flowReplyText: undefined, inboundBody: "[Allowed WhatsApp calls until 2027-01-15]" });
    expect(reply({ response: "accept", is_permanent: true }).inboundBody).toBe("[Allowed WhatsApp calls]");
    expect(reply({ response: "reject" }).inboundBody).toBe("[Did not allow WhatsApp calls]");
  });
});
