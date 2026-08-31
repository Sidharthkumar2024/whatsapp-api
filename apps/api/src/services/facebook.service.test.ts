import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  socialFindFirst: vi.fn(),
  decryptTokenIfNeeded: vi.fn((s: string) => s),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: { socialAccount: { findFirst: mocks.socialFindFirst } },
  };
});
vi.mock("../lib/tokenCrypto", () => ({
  decryptTokenIfNeeded: mocks.decryptTokenIfNeeded,
}));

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
            { sender: { id: "USER1" }, recipient: { id: "PAGE1" }, message: { text: "hi there" } },
          ],
        },
      ],
    };
    expect(parseFacebookWebhook(body)).toEqual([
      { pageId: "PAGE1", senderId: "USER1", text: "hi there" },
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
  beforeEach(() => mocks.socialFindFirst.mockReset());

  it("marks no_account when the page isn't connected to a tenant", async () => {
    mocks.socialFindFirst.mockResolvedValue(null);
    const out = await processFacebookEvents([{ pageId: "P", senderId: "U", text: "x" }]);
    expect(out[0].status).toBe("no_account");
  });

  it("resolves the tenant and marks ingested", async () => {
    mocks.socialFindFirst.mockResolvedValue({ tenantId: "t1", accessToken: "tok" });
    const out = await processFacebookEvents([{ pageId: "P", senderId: "U", text: "x" }]);
    expect(out[0]).toMatchObject({ status: "ingested", tenantId: "t1" });
  });
});

describe("outbound", () => {
  const realFetch = global.fetch;
  const fetchMock = vi.fn();
  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
    mocks.socialFindFirst.mockReset();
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
    mocks.socialFindFirst.mockResolvedValue(null);
    const r = await sendFacebookReply("t1", "U", "hi");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not connected/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sendFacebookReply delivers when connected", async () => {
    mocks.socialFindFirst.mockResolvedValue({ accessToken: "enc" });
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    const r = await sendFacebookReply("t1", "U", "hi");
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
    mocks.socialFindFirst.mockResolvedValue({ accessToken: "enc" });
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    const r = await sendFacebookMediaReply("t1", "U", "https://x/i.jpg");
    expect(r.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body as string).message.attachment.type).toBe("image");
  });
});
