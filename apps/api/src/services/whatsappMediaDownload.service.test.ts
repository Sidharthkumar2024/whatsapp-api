import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ storeMedia: vi.fn() }));
vi.mock("../lib/mediaStorage", () => ({ storeMedia: mocks.storeMedia }));

import {
  extForMime,
  extractInboundMedia,
  downloadWhatsAppMedia,
} from "./whatsappMediaDownload.service";

describe("extForMime", () => {
  it("maps known mimes and falls back to the subtype", () => {
    expect(extForMime("image/jpeg")).toBe("jpg");
    expect(extForMime("application/pdf")).toBe("pdf");
    // Office docs: explicit mapping, not the "bin" fallback (long dotted subtype).
    expect(
      extForMime("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ).toBe("docx");
    expect(extForMime("application/vnd.ms-excel")).toBe("xls");
    expect(extForMime("audio/ogg; codecs=opus")).toBe("ogg"); // strips params
    expect(extForMime("image/gif")).toBe("gif"); // unknown → subtype
    expect(extForMime("weird")).toBe("bin"); // no subtype → bin
  });
});

describe("extractInboundMedia", () => {
  it("pulls id + caption per media type", () => {
    expect(extractInboundMedia({ type: "image", image: { id: "m1", caption: "hi" } })).toEqual({
      kind: "image",
      mediaId: "m1",
      caption: "hi",
    });
    expect(extractInboundMedia({ type: "document", document: { id: "d1", filename: "report.pdf" } })).toEqual({
      kind: "document",
      mediaId: "d1",
      caption: "report.pdf", // filename used when no caption
    });
    expect(extractInboundMedia({ type: "audio", audio: { id: "a1" } })).toEqual({
      kind: "audio",
      mediaId: "a1",
      caption: "",
    });
  });

  it("returns null for non-media messages", () => {
    expect(extractInboundMedia({ type: "text" })).toBeNull();
    expect(extractInboundMedia({ type: "interactive" })).toBeNull();
    // media type declared but payload missing → null (defensive)
    expect(extractInboundMedia({ type: "image" })).toBeNull();
  });
});

describe("downloadWhatsAppMedia", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.storeMedia.mockResolvedValue({
      id: "abc",
      fileName: "abc.jpg",
      url: "/api/v1/media/file/t1/abc.jpg",
      sizeBytes: 3,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves the id, downloads bytes, stores them, and returns an absolute url", async () => {
    const fetchMock = vi
      .fn()
      // 1st call: the id → {url, mime_type} lookup
      .mockResolvedValueOnce({ ok: true, json: async () => ({ url: "https://cdn.meta/x", mime_type: "image/jpeg" }) })
      // 2nd call: the CDN download → bytes
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
    vi.stubGlobal("fetch", fetchMock);

    const out = await downloadWhatsAppMedia({
      mediaId: "MID",
      phoneNumberId: "PHONE-2",
      tenantId: "t1",
      accessToken: "TOKEN",
      apiBase: "https://api.example.com",
    });

    // Both hops carry the bearer token.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const metadataUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(metadataUrl.pathname).toMatch(/\/MID$/);
    expect(metadataUrl.searchParams.get("phone_number_id")).toBe("PHONE-2");
    expect(metadataUrl.searchParams.has("access_token")).toBe(false);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer TOKEN");
    expect(fetchMock.mock.calls[1][0]).toBe("https://cdn.meta/x");
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe("Bearer TOKEN");

    // Stored with the right extension + tenant.
    expect(mocks.storeMedia).toHaveBeenCalledWith({ tenantId: "t1", ext: "jpg", buffer: expect.any(Buffer) });

    // Returns an absolute, renderable URL.
    expect(out).toEqual({
      mediaUrl: "https://api.example.com/api/v1/media/file/t1/abc.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 3,
    });
  });

  it("throws (and never stores) when Meta's id lookup fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: false, status: 404 }));
    await expect(
      downloadWhatsAppMedia({ mediaId: "MID", phoneNumberId: "PHONE-2", tenantId: "t1", accessToken: "TOKEN" }),
    ).rejects.toThrow(/lookup failed \(404\)/);
    expect(mocks.storeMedia).not.toHaveBeenCalled();
  });

  it("throws when the lookup returns no download url", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ mime_type: "image/png" }) }));
    await expect(
      downloadWhatsAppMedia({ mediaId: "MID", phoneNumberId: "PHONE-2", tenantId: "t1", accessToken: "TOKEN" }),
    ).rejects.toThrow(/no download url/);
  });
});
