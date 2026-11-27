import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  socialFindMany: vi.fn(), tenant: vi.fn(), ingest: vi.fn(),
  decryptTokenIfNeeded: vi.fn((s: string) => s),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: { socialAccount: { findMany: mocks.socialFindMany }, tenant: { findFirst: mocks.tenant } },
  };
});
vi.mock("../lib/tokenCrypto", () => ({
  decryptTokenIfNeeded: mocks.decryptTokenIfNeeded,
}));

vi.mock("./channelIngest.service", () => ({ ingestInboundChannelMessage: mocks.ingest }));

import {
  parseFacebookWebhook,
  processFacebookEvents,
  buildFbMessagePayload,
  buildFbAttachmentPayload,
  sendFacebookMessage,
  sendFacebookReply,
  sendFacebookMediaReply,
} from "./facebook.service";

describe("parseFacebookWebhook", () => {
  it("extracts a text DM with page + sender ids", () => {
    const body = {
      entry: [
        {
          id: "PAGE1",
          messaging: [
            { sender: { id: "USER1" }, recipient: { id: "PAGE1" }, message: { mid: "fb-mid", text: "hi there" } },
          ],
        },
      ],
    };
    expect(parseFacebookWebhook(body)).toEqual([
      { pageId: "PAGE1", senderId: "USER1", text: "hi there", providerMessageId: "fb-mid" },
    ]);
  });

  it("skips echoes (our own outbound sends)", () => {
    const body = {
      entry: [
        {
          id: "PAGE1",
          messaging: [
            { sender: { id: "PAGE1" }, recipient: { id: "USER1" }, message: { text: "reply", is_echo: true } },
          ],
        },
      ],
    };
    expect(parseFacebookWebhook(body)).toEqual([]);
  });

  it("ignores malformed payloads", () => {
    expect(parseFacebookWebhook(null)).toEqual([]);
    expect(parseFacebookWebhook({ entry: "nope" })).toEqual([]);
    expect(parseFacebookWebhook({ entry: [{ id: "P", messaging: [{}] }] })).toEqual([]);
  });
});

describe("processFacebookEvents", () => {
  beforeEach(() => { mocks.socialFindMany.mockReset(); mocks.ingest.mockResolvedValue({ messageId: "m1" }); });

  it("marks no_account when the page isn't connected to a tenant", async () => {
    mocks.socialFindMany.mockResolvedValue([]);
    const out = await processFacebookEvents([{ pageId: "P", senderId: "U", text: "x", providerMessageId: "fb-mid" }]);
    expect(out[0].status).toBe("no_account");
  });

  it("resolves the tenant and marks ingested", async () => {
    mocks.socialFindMany.mockResolvedValue([{ tenantId: "t1", accessToken: "tok" }]);
    const out = await processFacebookEvents([{ pageId: "P", senderId: "U", text: "x", providerMessageId: "fb-mid" }]);
    expect(out[0]).toMatchObject({ status: "ingested", tenantId: "t1" });
  });
});

describe("outbound", () => {
  const realFetch = global.fetch;
  const fetchMock = vi.fn();
  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
    mocks.socialFindMany.mockReset(); mocks.tenant.mockResolvedValue({ id: "t1" });
    mocks.decryptTokenIfNeeded.mockImplementation((s: string) => s);
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("buildFbMessagePayload shapes the Graph payload", () => {
    expect(buildFbMessagePayload("U", "hi")).toEqual({
      recipient: { id: "U" },
      message: { text: "hi" },
    });
  });

  it("sendFacebookMessage POSTs with a Bearer token", async () => {
    fetchMock.mockResolvedValue(new Response('{"message_id":"fb.123"}', { status: 200 }));
    const r = await sendFacebookMessage("tok", "U", "hi");
    expect(r.ok).toBe(true);
    expect(r.messageId).toBe("fb.123");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/me/messages");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("sendFacebookReply skips when the page isn't connected", async () => {
    mocks.socialFindMany.mockResolvedValue([]);
    const r = await sendFacebookReply("t1", "U", "hi", "PAGE1");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not connected/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sendFacebookReply delivers when connected", async () => {
    mocks.socialFindMany.mockResolvedValue([{ tenantId: "t1", accessToken: "enc" }]);
    fetchMock.mockResolvedValueOnce(new Response('{"id":"PAGE1"}', { status: 200 })).mockResolvedValueOnce(new Response('{"message_id":"fb-confirmed"}', { status: 200 }));
    const r = await sendFacebookReply("t1", "U", "hi", "PAGE1");
    expect(r.ok).toBe(true);
    expect(mocks.decryptTokenIfNeeded).toHaveBeenCalledWith("enc");
  });

  it("buildFbAttachmentPayload shapes an image attachment", () => {
    expect(buildFbAttachmentPayload("U", "https://x/i.jpg")).toEqual({
      recipient: { id: "U" },
      message: { attachment: { type: "image", payload: { url: "https://x/i.jpg", is_reusable: true } } },
    });
  });

  it("sendFacebookMediaReply posts the attachment when connected", async () => {
    mocks.socialFindMany.mockResolvedValue([{ tenantId: "t1", accessToken: "enc" }]);
    fetchMock.mockResolvedValueOnce(new Response('{"id":"PAGE1"}', { status: 200 })).mockResolvedValueOnce(new Response('{"message_id":"fb-confirmed"}', { status: 200 }));
    const r = await sendFacebookMediaReply("t1", "U", "https://x/i.jpg", "PAGE1");
    expect(r.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[1];
    expect(JSON.parse(init.body as string).message.attachment.type).toBe("image");
  });
});

describe("Messenger signed-DM boundary", () => {
  it("drops missing IDs, self messages and mismatched Page recipients", () => {
    const event = { sender: { id: "user" }, recipient: { id: "PAGE1" }, message: { mid: "mid", text: "hello" } };
    for (const patch of [{ message: { text: "no id" } }, { sender: { id: "PAGE1" } }, { recipient: { id: "other" } }, { message: { ...event.message, is_self: true } }]) {
      expect(parseFacebookWebhook({ entry: [{ id: "PAGE1", messaging: [{ ...event, ...patch }] }] })).toEqual([]);
    }
  });
  it("uses a clear placeholder for unsupported media rather than treating it as an image", () => {
    expect(parseFacebookWebhook({ entry: [{ id: "PAGE1", messaging: [{ sender: { id: "user" }, message: { mid: "mid", attachments: [{ type: "file" }] } }] }] })[0]).toMatchObject({ unsupportedMedia: true, text: expect.stringContaining("Open it in Messenger") });
  });
  it("refuses multiple/foreign Page bindings and propagates persistence failure", async () => {
    const event = { pageId: "PAGE1", senderId: "user", providerMessageId: "mid", text: "hello" };
    mocks.socialFindMany.mockResolvedValueOnce([{ tenantId: "t1" }, { tenantId: "other" }]);
    await expect(processFacebookEvents([event])).rejects.toMatchObject({ statusCode: 409 });
    mocks.socialFindMany.mockResolvedValueOnce([{ tenantId: "t1" }]); mocks.ingest.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(processFacebookEvents([event])).rejects.toThrow("database unavailable");
  });
});

describe("Messenger receiving-account proof", () => {
  const fetcher = vi.fn();
  beforeEach(() => { vi.resetAllMocks(); mocks.tenant.mockResolvedValue({ id: "t1" }); vi.stubGlobal("fetch", fetcher); });
  afterEach(() => vi.unstubAllGlobals());
  it("does not send through a foreign, duplicated or unbound Page", async () => {
    mocks.socialFindMany.mockResolvedValueOnce([{ tenantId: "foreign", accessToken: "secret" }]);
    expect((await sendFacebookReply("t1", "user", "hi", "PAGE1")).ok).toBe(false);
    mocks.socialFindMany.mockResolvedValueOnce([{ tenantId: "t1", accessToken: "a" }, { tenantId: "other", accessToken: "b" }]);
    expect((await sendFacebookReply("t1", "user", "hi", "PAGE1")).ok).toBe(false);
    expect((await sendFacebookReply("t1", "user", "hi")).ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("verifies provider Page identity and rechecks token ownership before the POST", async () => {
    mocks.socialFindMany.mockResolvedValue([{ tenantId: "t1", accessToken: "enc" }]);
    fetcher.mockResolvedValueOnce(new Response('{"id":"OTHER_PAGE"}', { status: 200 }));
    expect((await sendFacebookReply("t1", "user", "hi", "PAGE1")).ok).toBe(false);
    expect(fetcher.mock.calls.every(([, init]) => init.method !== "POST")).toBe(true);
    fetcher.mockClear(); mocks.socialFindMany.mockResolvedValueOnce([{ tenantId: "t1", accessToken: "enc" }]).mockResolvedValueOnce([{ tenantId: "foreign", accessToken: "changed" }]);
    fetcher.mockResolvedValueOnce(new Response('{"id":"PAGE1"}', { status: 200 }));
    expect((await sendFacebookReply("t1", "user", "hi", "PAGE1")).ok).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("does not claim acceptance without a provider message ID or leak provider error bodies", async () => {
    fetcher.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    expect((await sendFacebookMessage("secret", "user", "hi")).ok).toBe(false);
    fetcher.mockResolvedValueOnce(new Response("secret token in provider diagnostic", { status: 400 }));
    const failed = await sendFacebookMessage("secret", "user", "hi");
    expect(failed.ok).toBe(false); expect(failed.error).not.toContain("token");
  });
});

// These regression fixtures model an enabled channel rollout; dedicated rollout tests cover denial.
vi.mock("./channelAvailability.service", () => ({
  assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true),
  getEffectiveChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
}));
