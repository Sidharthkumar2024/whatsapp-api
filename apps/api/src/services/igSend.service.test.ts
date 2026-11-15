import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  igFindUnique: vi.fn(),
  decryptTokenIfNeeded: vi.fn((s: string) => s),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: { instagramAccount: { findUnique: mocks.igFindUnique } },
  };
});
vi.mock("../lib/tokenCrypto", () => ({
  decryptTokenIfNeeded: mocks.decryptTokenIfNeeded,
}));

import {
  buildIgMessagePayload,
  buildIgAttachmentPayload,
  sendInstagramDm,
  sendInstagramReply,
  sendInstagramMediaReply,
} from "./igSend.service";

describe("buildIgMessagePayload", () => {
  it("shapes the Graph messaging payload", () => {
    expect(buildIgMessagePayload("psid1", "hello")).toEqual({
      recipient: { id: "psid1" },
      message: { text: "hello" },
    });
  });
});

describe("sendInstagramDm", () => {
  const realFetch = global.fetch;
  const fetchMock = vi.fn();
  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("sends a Bearer-authorized POST and reports success", async () => {
    fetchMock.mockResolvedValue(new Response('{"message_id":"ig.123"}', { status: 200 }));
    const r = await sendInstagramDm("tok", "psid1", "hi");
    expect(r.ok).toBe(true);
    expect(r.messageId).toBe("ig.123");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/me/messages");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("returns an error result on a non-2xx", async () => {
    fetchMock.mockResolvedValue(new Response("bad", { status: 400 }));
    const r = await sendInstagramDm("tok", "psid1", "hi");
    expect(r.ok).toBe(false);
    expect(r.error).toContain("Instagram 400");
  });
});

describe("sendInstagramReply", () => {
  const realFetch = global.fetch;
  const fetchMock = vi.fn();
  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
    mocks.igFindUnique.mockReset();
    mocks.decryptTokenIfNeeded.mockImplementation((s: string) => s);
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("skips when Instagram is not connected", async () => {
    mocks.igFindUnique.mockResolvedValue({ connected: false, accessToken: null });
    const r = await sendInstagramReply("t1", "psid1", "hi");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not connected/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("delivers when connected with a token", async () => {
    mocks.igFindUnique.mockResolvedValue({ connected: true, accessToken: "enc" });
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    const r = await sendInstagramReply("t1", "psid1", "hi");
    expect(r.ok).toBe(true);
    expect(mocks.decryptTokenIfNeeded).toHaveBeenCalledWith("enc");
  });

  it("buildIgAttachmentPayload shapes an image attachment", () => {
    expect(buildIgAttachmentPayload("psid1", "https://x/i.jpg")).toEqual({
      recipient: { id: "psid1" },
      message: { attachment: { type: "image", payload: { url: "https://x/i.jpg", is_reusable: true } } },
    });
  });

  it("sendInstagramMediaReply posts the attachment when connected", async () => {
    mocks.igFindUnique.mockResolvedValue({ connected: true, accessToken: "enc" });
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    const r = await sendInstagramMediaReply("t1", "psid1", "https://x/i.jpg");
    expect(r.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body as string).message.attachment.type).toBe("image");
  });
});
