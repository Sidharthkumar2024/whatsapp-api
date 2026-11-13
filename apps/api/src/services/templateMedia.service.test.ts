import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertTemplateMediaUpload, prepareMetaTemplateMedia } from "./templateMedia.service";
import { buildMetaTemplatePayload } from "./whatsappTemplate.service";

const mocks = vi.hoisted(() => ({ readMedia: vi.fn(), download: vi.fn(), fetch: vi.fn(), credentials: vi.fn() }));
vi.mock("../lib/mediaStorage", async (original) => ({ ...await original<typeof import("../lib/mediaStorage")>(), readMedia: mocks.readMedia }));
vi.mock("./flow/flowHttp", () => ({ requestPublicBytes: mocks.download }));
vi.mock("./platformSettings.service", () => ({
  getApiUrl: () => "http://localhost:3001",
  getMetaAppCredentials: mocks.credentials,
  isConfiguredMetaId: (value: string | null) => Boolean(value?.match(/^\d+$/)),
}));

const sample = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const fileName = "cc45f2df-89dd-43b1-9acf-cae3432aaf32.png";
const sampleUrl = `http://127.0.0.1:3001/api/v1/media/file/workspace/${fileName}`;
const handle = "4:dGVzdC1oYW5kbGU=:e:fixture";
const template = { name: "hello", language: "en_US", category: "MARKETING", bodyText: "Hello!", headerType: "IMAGE", headerMediaUrl: sampleUrl };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.credentials.mockResolvedValue({ appId: "123456789" });
  mocks.readMedia.mockResolvedValue(sample);
});
afterEach(() => vi.unstubAllGlobals());

describe("template media samples", () => {
  it("accepts the native GIF MP4 format, with its separate 3.5 MB upload cap", async () => {
    const mp4 = Buffer.alloc(3_500_000);
    mp4.write("ftyp", 4);
    expect(() => assertTemplateMediaUpload("gif", "video/mp4", mp4)).not.toThrow();
    expect(() => assertTemplateMediaUpload("gif", "video/mp4", Buffer.concat([mp4, Buffer.alloc(1)]))).toThrow("3.5 MB");
    expect(() => assertTemplateMediaUpload("gif", "image/gif", Buffer.from("GIF89a"))).toThrow("MP4");
    expect(() => assertTemplateMediaUpload("gif", "video/mp4", Buffer.from("invalid media"))).toThrow("contents");

    const gifUrl = "https://public.example/header.mp4";
    mocks.download.mockResolvedValue({ status: 200, contentType: "video/mp4", body: mp4 });
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: "upload:fixture" })).mockResolvedValueOnce(Response.json({ h: handle }));
    const ready = await prepareMetaTemplateMedia({ ...template, headerType: "GIF", headerMediaUrl: gifUrl }, "workspace", "fixture-token");
    expect(mocks.download).toHaveBeenCalledWith(gifUrl, expect.objectContaining({ maxResponseBytes: 3_500_000 }));
    expect(buildMetaTemplatePayload(ready).components[0]).toEqual({ type: "HEADER", format: "GIF", example: { header_handle: [handle] } });
  });

  it("reads the workspace file and sends only a resumable handle in the Meta template payload", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: "upload:MTphdHRhY2htZW50OjZ?sig=fixture_signature" }))
      .mockResolvedValueOnce(Response.json({ h: handle }));
    const ready = await prepareMetaTemplateMedia(template, "workspace", "fixture-token");
    expect(mocks.readMedia).toHaveBeenCalledWith({ tenantId: "workspace", fileName });
    expect(mocks.download).not.toHaveBeenCalled();
    const [startUrl, startRequest] = mocks.fetch.mock.calls[0];
    expect(startUrl.href).toContain("/123456789/uploads?file_name=header.png&file_length=8&file_type=image%2Fpng");
    expect(startRequest).toMatchObject({ method: "POST", redirect: "error" });
    expect(mocks.fetch.mock.calls[1][0]).toContain("/upload:MTphdHRhY2htZW50OjZ?sig=fixture_signature");
    expect(mocks.fetch.mock.calls[1][1]).toMatchObject({ method: "POST", headers: { file_offset: "0", "Content-Type": "image/png" }, body: new Uint8Array(sample) });
    expect(buildMetaTemplatePayload(ready).components[0]).toEqual({ type: "HEADER", format: "IMAGE", example: { header_handle: [handle] } });
    expect(template.headerMediaUrl).toBe(sampleUrl);
  });

  it("rejects a sample from another tenant before reading or sending it", async () => {
    await expect(prepareMetaTemplateMedia(template, "other", "fixture-token")).rejects.toThrow("this workspace");
    expect(mocks.readMedia).not.toHaveBeenCalled();
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("downloads public HTTPS once for matching carousel examples and rejects redirected Meta session IDs", async () => {
    const url = "https://public.example/header.png";
    mocks.download.mockResolvedValue({ status: 200, contentType: "image/png", body: sample });
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: "upload:fixture" })).mockResolvedValueOnce(Response.json({ h: handle }));
    const card = { headerType: "IMAGE", headerMediaUrl: url, bodyText: "Card text", buttons: [] };
    const ready = await prepareMetaTemplateMedia({ ...template, headerType: "NONE", headerMediaUrl: null, carousel: [card, card] }, "workspace", "fixture-token");
    expect(ready.carousel.map((item) => item.headerMediaUrl)).toEqual([handle, handle]);
    expect(mocks.download).toHaveBeenCalledOnce();
    expect(mocks.download).toHaveBeenCalledWith(url, expect.objectContaining({ httpsOnly: true, maxResponseBytes: 5 * 1024 * 1024 }));
    mocks.fetch.mockClear();
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: "https://elsewhere.example/session" }));
    await expect(prepareMetaTemplateMedia(template, "workspace", "fixture-token")).rejects.toThrow("could not open");
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });

  it("requires a sample for media templates and keeps ordinary text submissions offline", async () => {
    await expect(prepareMetaTemplateMedia({ ...template, headerMediaUrl: null }, "workspace", "fixture-token")).rejects.toThrow("sample file");
    const plain = { ...template, headerType: "NONE", headerMediaUrl: null };
    await expect(prepareMetaTemplateMedia(plain, "workspace", "fixture-token")).resolves.toBe(plain);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
