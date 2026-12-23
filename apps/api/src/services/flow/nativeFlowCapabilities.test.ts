import { expect, it } from "vitest";
import { assertNativeGraph, isNativeFlowCompatible, nativeFlowCapabilities } from "./nativeFlowCapabilities";

it.each(["SEND_TEMPLATE", "PAYMENT", "SEND_FORM", "CATALOG", "SAVE_WHATSAPP_NUMBER", "ASK_LOCATION"])("rejects WhatsApp-only %s before native activation", type => {
  expect(() => assertNativeGraph([{ id: "unsafe-step", type, config: {} }], "INSTAGRAM")).toThrow(/INSTAGRAM step unsafe-step/);
});
it("accepts a complete common text/question/button graph and harmless empty legacy fallback params", () => {
  const nodes = [{ id: "start", type: "START", config: {} }, { id: "question", type: "ASK_QUESTION", config: { question: "Your name?", saveAs: "name" } },
    { id: "choices", type: "BUTTONS", config: { body: "Choose", buttons: [{ id: "one", title: "One" }] } }, { id: "text", type: "MESSAGE", config: { text: "Hello", fallbackBodyParams: [] } }];
  expect(() => assertNativeGraph(nodes, "WEBCHAT", "message_received")).not.toThrow();
  expect(nativeFlowCapabilities().channels.find(channel => channel.channel === "FACEBOOK")?.replyButtonLimit).toBe(3);
});
it("rejects malformed, unsupported-trigger and provider-incompatible graph settings", () => {
  expect(isNativeFlowCompatible({ nodes: "malformed" }, "FACEBOOK")).toBe(false);
  expect(() => assertNativeGraph([{ id: "text", type: "MESSAGE", config: { text: "Hi", fallbackTemplateId: "wa-template" } }], "WEBCHAT")).toThrow(/WhatsApp template fallback/);
  expect(() => assertNativeGraph([{ id: "image", type: "IMAGE", config: { mediaUrl: "https://example.test/image.png", caption: "Hidden on provider" } }], "INSTAGRAM")).toThrow(/separate MESSAGE/);
  expect(() => assertNativeGraph([{ id: "start", type: "START", config: {} }], "WEBCHAT", "order_created")).toThrow(/cannot use trigger/);
});
