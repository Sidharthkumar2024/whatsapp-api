import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  igFindMany: vi.fn(), tenant: vi.fn(),
  decryptTokenIfNeeded: vi.fn((s: string) => s),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: { instagramAccount: { findMany: mocks.igFindMany }, tenant: { findFirst: mocks.tenant } },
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

  it("does not call Meta while Instagram is disabled", async () => {
    const { isChannelAvailable } = await import("./channelAvailability.service");
    vi.mocked(isChannelAvailable).mockResolvedValueOnce(false);
    expect(await sendInstagramDm("private-token", "recipient", "Blocked")).toMatchObject({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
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
    mocks.igFindMany.mockReset(); mocks.tenant.mockResolvedValue({ id: "t1" });
    mocks.decryptTokenIfNeeded.mockImplementation((s: string) => s);
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("skips when Instagram is not connected", async () => {
    mocks.igFindMany.mockResolvedValue([]);
    const r = await sendInstagramReply("t1", "psid1", "hi", "IG1");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not connected/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("delivers when connected with a token", async () => {
    mocks.igFindMany.mockResolvedValue([{ tenantId: "t1", connected: true, accessToken: "enc" }]);
    fetchMock.mockResolvedValueOnce(new Response('{"id":"PAGE1","instagram_business_account":{"id":"IG1"}}', { status: 200 })).mockResolvedValueOnce(new Response('{"message_id":"ig-confirmed"}', { status: 200 }));
    const r = await sendInstagramReply("t1", "psid1", "hi", "IG1");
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
    mocks.igFindMany.mockResolvedValue([{ tenantId: "t1", connected: true, accessToken: "enc" }]);
    fetchMock.mockResolvedValueOnce(new Response('{"id":"PAGE1","instagram_business_account":{"id":"IG1"}}', { status: 200 })).mockResolvedValueOnce(new Response('{"message_id":"ig-confirmed"}', { status: 200 }));
    const r = await sendInstagramMediaReply("t1", "psid1", "https://x/i.jpg", "IG1");
    expect(r.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[1];
    expect(JSON.parse(init.body as string).message.attachment.type).toBe("image");
  });
});

describe("Instagram receiving-account proof", () => {
  const fetcher = vi.fn();
  beforeEach(() => { vi.resetAllMocks(); mocks.tenant.mockResolvedValue({ id: "t1" }); mocks.decryptTokenIfNeeded.mockReturnValue("decrypted"); vi.stubGlobal("fetch", fetcher); });
  afterEach(() => vi.unstubAllGlobals());
  it("requires a unique tenant binding and exact provider identity before sending", async () => {
    mocks.igFindMany.mockResolvedValueOnce([{ tenantId: "foreign", accessToken: "enc" }]);
    expect((await sendInstagramReply("t1", "user", "hi", "IG1")).ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    mocks.igFindMany.mockResolvedValue([{ tenantId: "t1", accessToken: "enc" }]);
    fetcher.mockResolvedValueOnce(new Response('{"id":"PAGE1","instagram_business_account":{"id":"OTHER_IG"}}', { status: 200 }));
    expect((await sendInstagramReply("t1", "user", "hi", "IG1")).ok).toBe(false);
    expect(fetcher.mock.calls.every(([, init]) => init.method !== "POST")).toBe(true);
  });
  it("refuses a binding changed while checking the provider", async () => {
    mocks.igFindMany.mockResolvedValueOnce([{ tenantId: "t1", accessToken: "enc" }]).mockResolvedValueOnce([]);
    fetcher.mockResolvedValueOnce(new Response('{"id":"IG1"}', { status: 200 }));
    expect((await sendInstagramReply("t1", "user", "hi", "IG1")).ok).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("does not label an unacknowledged send successful", async () => {
    fetcher.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    expect((await sendInstagramDm("secret", "user", "hi")).ok).toBe(false);
  });
});

// These regression fixtures model an enabled channel rollout; dedicated rollout tests cover denial.
vi.mock("./channelAvailability.service", () => ({
  assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true),
  getEffectiveChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
}));
