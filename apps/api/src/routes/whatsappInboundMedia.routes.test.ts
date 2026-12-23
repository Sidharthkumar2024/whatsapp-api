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
  upsertContact: vi.fn(),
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
  respond: vi.fn(),
  transaction: vi.fn(),
  notifyOptIn: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    tenant: { findUnique: mocks.tenant },
    contact: { findUnique: mocks.contact, upsert: mocks.upsertContact, findFirst: mocks.contact },
    message: { update: mocks.updateMessage },
    wabaNumber: { findFirst: mocks.findReceiptMode },
    $transaction: mocks.transaction,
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
vi.mock("../services/optIn.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/optIn.service")>(),
  notifyInboundOptIn: mocks.notifyOptIn,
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
vi.mock("../services/flow/flowTrigger.service", () => ({ dispatchInboundMessageFlows: mocks.dispatch, dispatchFlowTriggers: vi.fn() }));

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
  app.use((_req, res, next) => {
    const send = res.send.bind(res);
    res.send = ((body: unknown) => { mocks.respond(res.statusCode); return send(body); }) as typeof res.send;
    next();
  });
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
  mocks.upsertContact.mockImplementation((...args) => mocks.contact(...args));
  mocks.findNumber.mockResolvedValue({ tenantId: tenant.id, wabaNumberId: "number-row" });
  mocks.findIdentity.mockResolvedValue({ phoneNumberId: "secondary-phone", accessToken: "secondary-credential" });
  mocks.findConversation.mockResolvedValue({ conversation, existingConvo: conversation, now: createdAt });
  mocks.createMessage.mockImplementation(async ({ metaMessageId }) => ({ id: metaMessageId, createdAt, isFirstMessage: false }));
  mocks.hasProcessed.mockResolvedValue(false);
  mocks.download.mockResolvedValue({ mediaUrl, mimeType: "image/jpeg", sizeBytes: 42 });
  mocks.resume.mockResolvedValue(false);
  mocks.notifyOptIn.mockImplementation(async args => {
    const actual = await vi.importActual<typeof import("../services/optIn.service")>("../services/optIn.service");
    return actual.notifyInboundOptIn(args);
  });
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

describe("durable ordinary inbound acknowledgement", () => {
  const hi = { from: "12025550101", id: "durable-hi-message", timestamp, type: "text", text: { body: "Hi" } };
  const stages = ["contact", "conversation", "message"] as const;
  function stageMock(stage: typeof stages[number]) {
    return stage === "contact" ? mocks.upsertContact : stage === "conversation" ? mocks.findConversation : mocks.createMessage;
  }
  function stageResult(stage: typeof stages[number]) {
    return stage === "contact" ? { id: "contact-a", name: "Customer", phoneNumber: "+12025550101", optedOut: false }
      : stage === "conversation" ? { conversation, existingConvo: conversation, now: createdAt }
      : { id: hi.id, createdAt, isFirstMessage: false };
  }

  it.each(stages)("does not acknowledge before the %s write completes", async stage => {
    let release!: (value: unknown) => void;
    stageMock(stage).mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    const response = deliverMessages("secondary-phone", [hi]);
    try {
      await vi.waitFor(() => expect(stageMock(stage)).toHaveBeenCalledTimes(1));
      expect(mocks.respond).not.toHaveBeenCalled();
      expect(mocks.emitWebhook).not.toHaveBeenCalled();
      expect(mocks.dispatch).not.toHaveBeenCalled();
    } finally { release(stageResult(stage)); }
    expect((await response).status).toBe(200);
    await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledWith(tenant.id, "MESSAGE_RECEIVED", expect.objectContaining({ messageId: hi.id })));
  });

  it.each(stages)("returns 503 for a rejected %s write and accepts the provider retry once", async stage => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    stageMock(stage).mockRejectedValueOnce(new Error("Private database detail that must not be logged"));
    try {
      const failed = await deliverMessages("secondary-phone", [hi]);
      expect(failed.status).toBe(503); expect(await failed.text()).toBe("Temporarily unavailable");
      expect(mocks.respond).not.toHaveBeenCalledWith(200);
      expect(mocks.emitWebhook).not.toHaveBeenCalled();
      expect(JSON.stringify(error.mock.calls)).not.toContain("Private database detail");
      await postMessages("secondary-phone", [hi]);
      await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledTimes(1));
      mocks.hasProcessed.mockResolvedValue(true);
      await postMessages("secondary-phone", [hi]);
      expect(mocks.emitWebhook).toHaveBeenCalledTimes(1);
      expect(mocks.createMessage).toHaveBeenCalledTimes(stage === "message" ? 2 : 1);
    } finally { error.mockRestore(); }
  });

  it("persists every message in a batch before acknowledging or starting follow-ups", async () => {
    let release!: (value: unknown) => void;
    mocks.createMessage.mockResolvedValueOnce({ id: "first", createdAt, isFirstMessage: false })
      .mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    const response = deliverMessages("secondary-phone", [{ ...hi, id: "first" }, { ...hi, id: "second" }]);
    try {
      await vi.waitFor(() => expect(mocks.createMessage).toHaveBeenCalledTimes(2));
      expect(mocks.respond).not.toHaveBeenCalled();
      expect(mocks.emitWebhook).not.toHaveBeenCalled();
    } finally { release({ id: "second", createdAt, isFirstMessage: false }); }
    expect((await response).status).toBe(200);
    await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledTimes(2));
  });

  it("keeps a committed message's follow-up once when a later batch write fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const accepted = new Set<string>();
    mocks.hasProcessed.mockImplementation(id => Promise.resolve(accepted.has(id)));
    let failSecond = true;
    mocks.createMessage.mockImplementation(async ({ metaMessageId }) => {
      if (metaMessageId === "second" && failSecond) { failSecond = false; throw new Error("write failed"); }
      accepted.add(metaMessageId); return { id: metaMessageId, createdAt, isFirstMessage: false };
    });
    const batch = [{ ...hi, id: "first" }, { ...hi, id: "second" }];
    try {
      expect((await deliverMessages("secondary-phone", batch)).status).toBe(503);
      await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledTimes(1));
      await postMessages("secondary-phone", batch);
      await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledTimes(2));
      expect(mocks.emitWebhook.mock.calls.map(call => call[2].messageId)).toEqual(["first", "second"]);
    } finally { error.mockRestore(); }
  });

  it("acknowledges committed messages despite a failed follow-up and continues the next message", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.emit.mockImplementationOnce(() => { throw new Error("Private downstream detail"); });
    try {
      const response = await deliverMessages("secondary-phone", [{ ...hi, id: "first" }, { ...hi, id: "second" }]);
      expect(response.status).toBe(200);
      expect(mocks.createMessage).toHaveBeenCalledTimes(2);
      await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledWith(tenant.id, "MESSAGE_RECEIVED", expect.objectContaining({ messageId: "second" })));
      expect(warn).toHaveBeenCalledWith("[whatsapp:webhook] inbound follow-up failed");
      expect(JSON.stringify(warn.mock.calls)).not.toContain("Private downstream detail");
    } finally { warn.mockRestore(); }
  });

  it.each(["conversation", "message"] as const)("diagnoses an unavailable or concurrently replayed %s without exposing message data", async stage => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    stageMock(stage).mockResolvedValueOnce(null);
    try {
      await postMessages("secondary-phone", [hi]);
      expect(warn).toHaveBeenCalledWith("[whatsapp:webhook] signed inbound skipped", {
        reason: stage === "conversation" ? "thread_unavailable_or_duplicate" : "message_unavailable_or_duplicate", count: 1,
      });
      expect(mocks.emitWebhook).not.toHaveBeenCalled();
      expect(JSON.stringify(warn.mock.calls)).not.toContain(hi.id);
    } finally { warn.mockRestore(); }
  });

  it("reports an unknown signed receiving number without logging the message or provider identifiers", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.findNumber.mockResolvedValue(null);
    try {
      await postMessages("private-unmapped-phone", [{ ...hi, text: { body: "Private customer message" } }]);
      expect(warn).toHaveBeenCalledWith("[whatsapp:webhook] signed inbound skipped", { reason: "unknown_receiving_number", count: 1 });
      expect(JSON.stringify(warn.mock.calls)).not.toContain("Private customer message");
      expect(JSON.stringify(warn.mock.calls)).not.toContain("private-unmapped-phone");
      expect(mocks.createMessage).not.toHaveBeenCalled();
    } finally { warn.mockRestore(); }
  });

  it.each([undefined, "", "US.private-bsuid", "01234567890"])("retries a missing or invalid sender phone (%s) without inventing a contact identity", async from => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await deliverMessages("secondary-phone", [{ ...hi, from, from_user_id: "US.private-bsuid", text: { body: "Private username message" } }]);
      expect(response.status).toBe(503);
      expect(await response.text()).toBe("Temporarily unavailable");
      expect(mocks.upsertContact).not.toHaveBeenCalled();
      expect(mocks.findConversation).not.toHaveBeenCalled();
      expect(mocks.createMessage).not.toHaveBeenCalled();
      expect(mocks.emitWebhook).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith("[whatsapp:webhook] signed inbound unsupported sender", { reason: "missing_or_invalid_sender_phone", count: 1 });
      expect(JSON.stringify([...warn.mock.calls, ...error.mock.calls])).not.toContain("private-bsuid");
      expect(JSON.stringify([...warn.mock.calls, ...error.mock.calls])).not.toContain("Private username message");
    } finally { warn.mockRestore(); error.mockRestore(); }
  });
});

describe("durable inbound consent ordering", () => {
  async function consentFixture() {
    const { createInboundMessageOnce } = await vi.importActual<typeof import("../services/whatsappWebhook.service")>("../services/whatsappWebhook.service");
    const saved = new Set<string>();
    const state = { optedOut: false, optedOutAt: null as Date | null, optedInAt: null as Date | null, optInSource: null as string | null };
    let failConsent = false;
    mocks.contact.mockImplementation(async () => ({ id: "contact-a", name: "Customer", phoneNumber: "+12025550101", ...state }));
    mocks.hasProcessed.mockImplementation(async id => saved.has(id));
    mocks.createMessage.mockImplementation(createInboundMessageOnce);
    mocks.transaction.mockImplementation(async work => {
      const pending = { ...state };
      const inserted: string[] = [];
      const result = await work({
        conversation: {
          findUnique: async () => ({
            contact: { optedOut: pending.optedOut }, tenant: { wabaPhoneNumber: "primary-phone" },
            wabaNumber: { tenantId: tenant.id, phoneNumberId: "secondary-phone" },
          }),
          findFirst: async () => null,
          update: async () => ({}),
        },
        message: { create: async ({ data }: any) => {
          if (saved.has(data.metaMessageId)) throw { code: "P2002" };
          inserted.push(data.metaMessageId); return { ...data, id: data.metaMessageId, createdAt };
        } },
        contact: { updateMany: async ({ where, data }: any) => {
          if (failConsent) { failConsent = false; throw new Error("Private consent database detail"); }
          if ((where.optedOut !== undefined && where.optedOut !== pending.optedOut)
            || (where.optedInAt === null && pending.optedInAt !== null)) return { count: 0 };
          Object.assign(pending, data); return { count: 1 };
        } },
      });
      Object.assign(state, pending);
      inserted.forEach(id => saved.add(id));
      return result;
    });
    return { state, saved, rejectConsentOnce: () => { failConsent = true; } };
  }

  it.each([
    { texts: ["START", "STOP"], optedOut: true },
    { texts: ["STOP", "START"], optedOut: false },
  ])("commits $texts in order before acknowledging and preserves final consent on replay", async ({ texts, optedOut }) => {
    const { state, saved } = await consentFixture();
    const batch = texts.map((body, index) => ({ from: "12025550101", id: `consent-${index}`, timestamp, type: "text", text: { body } }));
    mocks.respond.mockImplementation(status => {
      expect(status).toBe(200); expect(saved.size).toBe(2); expect(state.optedOut).toBe(optedOut);
      expect(mocks.emitWebhook).not.toHaveBeenCalled();
    });
    await postMessages("secondary-phone", batch);
    mocks.respond.mockReset();
    await vi.waitFor(() => expect(mocks.emitWebhook.mock.calls.filter(call => call[1] === "MESSAGE_RECEIVED")).toHaveLength(2));
    expect(state.optedOut).toBe(optedOut);
    await postMessages("secondary-phone", batch);
    expect(mocks.createMessage).toHaveBeenCalledTimes(2);
    expect(state.optedOut).toBe(optedOut);
  });

  it("rolls back a message when its consent write fails so a retry persists both once", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { saved, state, rejectConsentOnce } = await consentFixture();
    const message = { from: "12025550101", id: "retry-consent", timestamp, type: "text", text: { body: "START" } };
    rejectConsentOnce();
    try {
      expect((await deliverMessages("secondary-phone", [message])).status).toBe(503);
      expect(saved.size).toBe(0); expect(state.optedInAt).toBeNull();
      expect(mocks.emitWebhook).not.toHaveBeenCalled();
      expect(JSON.stringify(error.mock.calls)).not.toContain("Private consent database detail");
      await postMessages("secondary-phone", [message]);
      await vi.waitFor(() => expect(mocks.emitWebhook.mock.calls.filter(call => call[1] === "MESSAGE_RECEIVED")).toHaveLength(1));
      expect(saved.size).toBe(1); expect(state.optInSource).toBe("replied_start");
      await postMessages("secondary-phone", [message]);
      expect(mocks.createMessage).toHaveBeenCalledTimes(2);
    } finally { error.mockRestore(); }
  });

  it("continues media and realtime follow-ups if the committed consent notification fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await consentFixture();
    mocks.notifyOptIn.mockRejectedValueOnce(new Error("Private consent notification detail"));
    const message = { from: "12025550101", id: "consent-media", timestamp, type: "image", image: { id: "media-id" } };
    try {
      await postMessages("secondary-phone", [message]);
      await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledWith(tenant.id, "MESSAGE_RECEIVED", expect.objectContaining({ messageId: message.id })));
      await vi.waitFor(() => expect(mocks.download).toHaveBeenCalledTimes(1));
      expect(warn).toHaveBeenCalledWith("[whatsapp:webhook] consent follow-up failed");
      expect(JSON.stringify(warn.mock.calls)).not.toContain("Private consent notification detail");
    } finally { warn.mockRestore(); }
  });
});

it.each(["primary-phone", "secondary-phone"])("accepts signed plain Hi for the exact receiving number %s and ignores a replay", async phoneNumberId => {
  mocks.findIdentity.mockResolvedValue({ phoneNumberId, accessToken: "receiving-number-credential" });
  const message = { from: "12025550101", id: "plain-hi-message", timestamp, type: "text", text: { body: "Hi" } };
  await postMessages(phoneNumberId, [message]);
  await vi.waitFor(() => expect(mocks.emitWebhook).toHaveBeenCalledWith(tenant.id, "MESSAGE_RECEIVED", expect.objectContaining({ messageId: message.id })));
  expect(mocks.findNumber).toHaveBeenCalledWith(phoneNumberId);
  expect(mocks.createMessage).toHaveBeenCalledWith(expect.objectContaining({
    content: "Hi", metaMessageId: message.id, conversationId: conversation.id,
    whatsappScope: { tenantId: tenant.id, contactId: "contact-a", phoneNumberId },
  }));
  expect(mocks.download).not.toHaveBeenCalled();
  mocks.hasProcessed.mockResolvedValue(true);
  await postMessages(phoneNumberId, [message]);
  expect(mocks.createMessage).toHaveBeenCalledTimes(1);
  expect(mocks.emitWebhook).toHaveBeenCalledTimes(1);
});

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
    const opaqueRow = "nxb_0a1bb400-4c46-4f60-8a04-f1a9c35ab123_10";
    mocks.resume.mockImplementation(async ({ reply }) => reply?.kind === "button" && [opaqueId, opaqueRow].includes(reply.buttonId));
    await postMessages("primary-phone", [
      { from: "12025550101", id: "button-message", timestamp, type: "interactive", interactive: { type: "button_reply", button_reply: { id: opaqueId } } },
      { from: "12025550101", id: "text-message", timestamp, type: "text", text: { body: "Sales" } },
      { from: "12025550101", id: "list-message", timestamp, type: "interactive", interactive: { type: "list_reply", list_reply: { id: "legacy-item", title: "List" } } },
      { from: "12025550101", id: "menu-message", timestamp, type: "interactive", interactive: { type: "list_reply", list_reply: { id: opaqueRow, title: "Delivery" } } },
    ]);
    await vi.waitFor(() => expect(mocks.dispatch).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(mocks.resume).toHaveBeenCalledTimes(4));
    expect(mocks.resume.mock.calls.map(([args]) => [args.inboundText, args.reply])).toEqual([
      [opaqueId, { kind: "button", buttonId: opaqueId }],
      ["Sales", { kind: "text", text: "Sales" }],
      ["legacy-item", undefined],
      [opaqueRow, { kind: "button", buttonId: opaqueRow }],
    ]);
    expect(mocks.dispatch.mock.calls.map(([args]) => args.text)).toEqual(["Sales", "legacy-item"]);
  });
});

// Existing transport/config fixtures model an enabled rollout.
vi.mock("../services/channelAvailability.service", () => ({ assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true) }));
