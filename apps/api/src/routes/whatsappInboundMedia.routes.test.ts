import { createHmac } from "node:crypto";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// auth.service reads JWT secrets at import time; do not depend on another test file setting them.
vi.hoisted(() => {
  process.env.JWT_SECRET ??= "test-only-jwt-secret";
  process.env.JWT_REFRESH_SECRET ??= "test-only-jwt-refresh-secret";
});
import { webhookRouter } from "./whatsapp.routes";

const secret = "fixture-inbound-whatsapp-secret";
const mocks = vi.hoisted(() => ({
  tenant: vi.fn(),
  contact: vi.fn(),
  updateMessage: vi.fn(),
  findNumber: vi.fn(),
  findIdentity: vi.fn(),
  findReceiptMode: vi.fn(),
  resolveNumberCredentials: vi.fn(),
  findConversation: vi.fn(),
  createMessage: vi.fn(),
  hasProcessed: vi.fn(),
  persistForm: vi.fn(),
  download: vi.fn(),
  emit: vi.fn(),
  emitWebhook: vi.fn(),
  resume: vi.fn(),
  dispatch: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    tenant: { findUnique: mocks.tenant },
    contact: { findUnique: mocks.contact, upsert: mocks.contact, findFirst: mocks.contact },
    message: { update: mocks.updateMessage },
    wabaNumber: { findFirst: mocks.findReceiptMode },
  },
}));
vi.mock("../services/platformSettings.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/platformSettings.service")>(),
  getMetaAppCredentials: async () => ({ appSecret: secret }),
}));
vi.mock("../services/wabaNumber.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/wabaNumber.service")>(),
  resolveInboundNumber: mocks.findNumber,
  resolveSendIdentity: mocks.findIdentity,
  resolveNumberCredentials: mocks.resolveNumberCredentials,
}));
vi.mock("../services/whatsappInboundConversation.service", () => ({
  findOrCreateInboundWhatsAppConversation: mocks.findConversation,
}));
vi.mock("../services/whatsappWebhook.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/whatsappWebhook.service")>(),
  hasProcessedMetaMessage: mocks.hasProcessed,
  createInboundMessageOnce: mocks.createMessage,
}));
vi.mock("../services/whatsappFormResponse.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/whatsappFormResponse.service")>(),
  persistFormSubmission: mocks.persistForm,
}));
vi.mock("../services/whatsappMediaDownload.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/whatsappMediaDownload.service")>(),
  downloadWhatsAppMedia: mocks.download,
}));
vi.mock("../lib/realtime", () => ({ emitToConversation: mocks.emit }));
vi.mock("../services/webhook.service", () => ({ emitWebhookEvent: mocks.emitWebhook }));
vi.mock("../services/whatsappNotification.service", () => ({ notifyTenantInboundReply: async () => undefined }));
vi.mock("../services/automationRunner.service", () => ({ fireAutomation: async () => undefined }));
vi.mock("../services/pushNotification.service", () => ({ sendToConversationViewers: async () => undefined }));
vi.mock("../services/nps.service", () => ({ captureNpsReply: async () => undefined }));
vi.mock("../services/flow/flowWait.service", () => ({ resumeWaitingFlowRuns: mocks.resume }));
vi.mock("../services/flow/flowTrigger.service", () => ({ dispatchInboundMessageFlows: mocks.dispatch }));

let server: Server;
let url: string;
const timestamp = "1794312000";
const createdAt = new Date(Number(timestamp) * 1000);
const tenant = { id: "tenant-a", wabaPhoneNumber: "primary-phone", wabaAccessToken: "primary-credential" };
const conversation = { id: "conversation-a", agentId: null, lastInboundAt: createdAt };
const mediaUrl = "https://media.example.com/fixture.jpg";

beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, buffer) => Object.assign(req, { rawBody: buffer }) }));
  app.use("/webhooks/whatsapp", webhookRouter);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("WhatsApp webhook fixture did not start.");
  url = `http://127.0.0.1:${address.port}/webhooks/whatsapp`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.tenant.mockResolvedValue(tenant);
  mocks.contact.mockResolvedValue({ id: "contact-a", name: "Customer", phoneNumber: "+12025550101", optedOut: false });
  mocks.findNumber.mockResolvedValue({ tenantId: tenant.id, wabaNumberId: "number-row" });
  mocks.findIdentity.mockResolvedValue({ phoneNumberId: "secondary-phone", accessToken: "secondary-credential" });
  mocks.findConversation.mockResolvedValue({ conversation, existingConvo: conversation, now: createdAt });
  mocks.createMessage.mockImplementation(async ({ metaMessageId }) => ({ id: metaMessageId, createdAt, isFirstMessage: false }));
  mocks.hasProcessed.mockResolvedValue(false);
  mocks.download.mockResolvedValue({ mediaUrl, mimeType: "image/jpeg", sizeBytes: 42 });
  mocks.resume.mockResolvedValue(false);
});

async function deliverMessages(phoneNumberId: string, messages: Record<string, unknown>[], validSignature = true) {
  const body = JSON.stringify({ entry: [{ id: "waba-a", changes: [{
    field: "messages",
    value: { metadata: { phone_number_id: phoneNumberId }, messages },
  }] }] });
  const signature = createHmac("sha256", validSignature ? secret : "wrong-secret").update(body).digest("hex");
  return fetch(url, { method: "POST", headers: {
    "content-type": "application/json",
    "x-hub-signature-256": `sha256=${signature}`,
  }, body });
}

async function postMessages(phoneNumberId: string, messages: Record<string, unknown>[]) {
  const response = await deliverMessages(phoneNumberId, messages);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("EVENT_RECEIVED");
}

it("only sends an arrival read receipt for a newly saved message on the opted-in receiving number", async () => {
  const inbound = { from: "12025550101", id: "arrival-message", timestamp, type: "text", text: { body: "Hello" } };
  mocks.findReceiptMode.mockResolvedValue({ readReceiptsOnArrival: true });
  mocks.resolveNumberCredentials.mockResolvedValue({ status: "ACTIVE", phoneNumberId: "secondary-phone", accessToken: "test-token" });
  const originalFetch = globalThis.fetch;
  const provider = vi.fn(async () => Response.json({ success: true }));
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, options) =>
    String(input).startsWith(url) ? originalFetch(input, options) : provider());
  try {
    await postMessages("secondary-phone", [inbound]);
    await vi.waitFor(() => expect(provider).toHaveBeenCalledOnce());
    expect(mocks.findReceiptMode).toHaveBeenCalledWith({
      where: { id: "number-row", tenantId: "tenant-a", status: "ACTIVE", phoneNumberId: "secondary-phone" },
      select: { readReceiptsOnArrival: true },
    });
    expect(fetchSpy).toHaveBeenCalledWith(expect.stringMatching(/secondary-phone\/messages$/), expect.objectContaining({
      body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: "arrival-message" }),
    }));
    mocks.findReceiptMode.mockResolvedValue({ readReceiptsOnArrival: false });
    await postMessages("secondary-phone", [{ ...inbound, id: "open-only-message" }]);
    mocks.hasProcessed.mockResolvedValueOnce(true);
    await postMessages("secondary-phone", [inbound]);
    expect(mocks.findReceiptMode).toHaveBeenCalledTimes(2);
    expect(provider).toHaveBeenCalledOnce();
  } finally {
    fetchSpy.mockRestore();
  }
});

describe("signed WhatsApp Form callbacks", () => {
  const responseJson = JSON.stringify({ flow_token: "original-send-token", q_answer: "Confirmed" });
  const form = {
    from: "12025550101", id: "form-message", timestamp, type: "interactive",
    interactive: { type: "nfm_reply", nfm_reply: { response_json: responseJson } },
  };

  it("returns 503 on persistence failure and retries the form independently of an existing Inbox message", async () => {
    const notify = vi.fn().mockResolvedValue(undefined);
    mocks.persistForm.mockRejectedValueOnce(new Error("response write failed")).mockResolvedValueOnce(notify);

    const failed = await deliverMessages("secondary-phone", [form]);
    expect(failed.status).toBe(503);
    expect(await failed.text()).toBe("Temporarily unavailable");
    await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledTimes(1));
    mocks.hasProcessed.mockResolvedValue(true);

    await postMessages("secondary-phone", [form]);
    await postMessages("secondary-phone", [form]);
    expect(mocks.persistForm).toHaveBeenCalledTimes(3);
    expect(mocks.persistForm).toHaveBeenCalledWith({
      tenantId: tenant.id, sender: form.from, receivingPhoneNumberId: "secondary-phone", responseJson,
    });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(mocks.createMessage).toHaveBeenCalledTimes(1);
    expect(mocks.emitWebhook).toHaveBeenCalledTimes(1);
  });

  it("keeps committed follow-up when a later item makes the callback retryable", async () => {
    const notify = vi.fn().mockResolvedValue(undefined);
    mocks.hasProcessed.mockResolvedValue(true);
    mocks.persistForm.mockResolvedValueOnce(notify).mockRejectedValueOnce(new Error("second write failed"));
    const failed = await deliverMessages("secondary-phone", [form, { ...form, id: "later-form" }]);
    expect(failed.status).toBe(503);
    expect(await failed.text()).toBe("Temporarily unavailable");
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(mocks.createMessage).not.toHaveBeenCalled();
  });

  it("keeps the ordinary Inbox message and its effects once for a successful callback and replay", async () => {
    const notify = vi.fn().mockResolvedValue(undefined);
    let finishPersist!: () => void;
    const pending = new Promise<void>((resolve) => { finishPersist = resolve; });
    mocks.persistForm.mockImplementationOnce(async () => {
      await pending;
      return notify;
    });
    let acknowledged = false;
    const posted = postMessages("secondary-phone", [form]).then(() => { acknowledged = true; });
    try {
      await vi.waitFor(() => expect(mocks.persistForm).toHaveBeenCalledTimes(1));
      expect(acknowledged).toBe(false);
      expect(mocks.createMessage).not.toHaveBeenCalled();
    } finally {
      finishPersist();
    }
    await posted;
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(mocks.emitWebhook).toHaveBeenCalledWith(tenant.id, "MESSAGE_RECEIVED", expect.objectContaining({ messageId: form.id }));
    mocks.hasProcessed.mockResolvedValue(true);
    await postMessages("secondary-phone", [form]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(mocks.createMessage).toHaveBeenCalledTimes(1);
    expect(mocks.emitWebhook).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid signature before resolving the business number or form", async () => {
    const rejected = await deliverMessages("secondary-phone", [form], false);
    expect(rejected.status).toBe(403);
    expect(await rejected.text()).toBe("Forbidden");
    expect(mocks.findNumber).not.toHaveBeenCalled();
    expect(mocks.persistForm).not.toHaveBeenCalled();
  });
});

async function postInbound(phoneNumberId = "secondary-phone") {
  await postMessages(phoneNumberId, [
    { from: "12025550101", id: "image-message", timestamp, type: "image", image: { id: "media-id" } },
    { from: "12025550101", id: "text-message", timestamp, type: "text", text: { body: "Next message" } },
  ]);
  await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledWith(tenant.id, "MESSAGE_RECEIVED", expect.objectContaining({ messageId: "text-message" })));
}

describe("WhatsApp inbound media webhook", () => {
  it("downloads with the secondary credential and refreshes its conversation after storing the attachment", async () => {
    await postInbound();

    expect(mocks.findIdentity).toHaveBeenCalledWith(tenant.id, "number-row");
    expect(mocks.download).toHaveBeenCalledTimes(1);
    expect(mocks.download).toHaveBeenCalledWith({
      tenantId: tenant.id, mediaId: "media-id", phoneNumberId: "secondary-phone", accessToken: "secondary-credential",
    });
    expect(mocks.updateMessage).toHaveBeenCalledWith({
      where: { id: "image-message", conversationId: conversation.id },
      data: { mediaUrl, mediaType: "image" },
    });
    expect(mocks.emit).toHaveBeenCalledWith(tenant.id, conversation.id, "conversation:updated", { conversationId: conversation.id });
  });

  it.each([null, { phoneNumberId: "other-phone", accessToken: "other-credential" }])(
    "continues handling messages when the receiving identity is unavailable or different (%j)", async (identity) => {
      mocks.findIdentity.mockResolvedValue(identity);

      await postInbound();
      expect(mocks.download).not.toHaveBeenCalled();
      expect(mocks.updateMessage).not.toHaveBeenCalled();
    },
  );

  it("continues handling messages when the receiving number became disabled", async () => {
    mocks.findIdentity.mockRejectedValue(new Error("Number disabled"));

    await postInbound();
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.updateMessage).not.toHaveBeenCalled();
  });

  it("uses the legacy tenant credential only for its saved primary without a mirror", async () => {
    mocks.findNumber.mockResolvedValue({ tenantId: tenant.id, wabaNumberId: "" });

    await postInbound("primary-phone");
    expect(mocks.findIdentity).not.toHaveBeenCalled();
    expect(mocks.download).toHaveBeenCalledTimes(1);
    expect(mocks.download).toHaveBeenCalledWith({
      tenantId: tenant.id, mediaId: "media-id", phoneNumberId: "primary-phone", accessToken: "primary-credential",
    });
    mocks.download.mockClear();
    mocks.emitWebhook.mockClear();

    await postInbound("other-phone");
    expect(mocks.download).not.toHaveBeenCalled();
  });
});

describe("WhatsApp chatbot reply webhook", () => {
  it("sends signed taps without a display title to the waiting flow and preserves other inbound routes", async () => {
    const opaqueId = "nxb_0a1bb400-4c46-4f60-8a04-f1a9c35ab123_1";
    mocks.resume.mockImplementation(async ({ reply }) => reply?.kind === "button" && reply.buttonId === opaqueId);
    await postMessages("primary-phone", [
      { from: "12025550101", id: "button-message", timestamp, type: "interactive", interactive: { type: "button_reply", button_reply: { id: opaqueId } } },
      { from: "12025550101", id: "text-message", timestamp, type: "text", text: { body: "Sales" } },
      { from: "12025550101", id: "list-message", timestamp, type: "interactive", interactive: { type: "list_reply", list_reply: { id: "legacy-item", title: "List" } } },
    ]);
    await vi.waitFor(() => expect(mocks.dispatch).toHaveBeenCalledTimes(2));
    expect(mocks.resume.mock.calls.map(([args]) => [args.inboundText, args.reply])).toEqual([
      [opaqueId, { kind: "button", buttonId: opaqueId }],
      ["Sales", { kind: "text", text: "Sales" }],
      ["legacy-item", undefined],
    ]);
    expect(mocks.dispatch.mock.calls.map(([args]) => args.text)).toEqual(["Sales", "legacy-item"]);
  });
});

// Existing transport/config fixtures model an enabled rollout.
vi.mock("../services/channelAvailability.service", () => ({ assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true) }));
