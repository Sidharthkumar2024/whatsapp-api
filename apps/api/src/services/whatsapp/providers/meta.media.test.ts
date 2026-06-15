import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Verify the Meta adapter builds the right Graph media payload per kind.
// global fetch is mocked so the tests run without a live WABA.

describe("metaProvider.sendMedia", () => {
  const originalFetch = global.fetch;
  const fetchMock = vi.fn();

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function okResponse(body: Record<string, unknown>): Response {
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  it("sends an image with link + caption (no filename)", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.img" }] }));
    const { metaProvider } = await import("./meta");

    const result = await metaProvider.sendMedia({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      mediaType: "image",
      link: "https://cdn.example.com/a.jpg",
      caption: "hello",
    });

    expect(result.providerMessageId).toBe("wamid.img");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/PN1/messages");
    const body = JSON.parse(init?.body as string);
    expect(body).toMatchObject({
      messaging_product: "whatsapp",
      to: "919999999999",
      type: "image",
      image: { link: "https://cdn.example.com/a.jpg", caption: "hello" },
    });
    expect(body.image.filename).toBeUndefined();
  });

  it("sends a document with filename", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.doc" }] }));
    const { metaProvider } = await import("./meta");

    await metaProvider.sendMedia({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      mediaType: "document",
      link: "https://cdn.example.com/b.pdf",
      filename: "b.pdf",
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.type).toBe("document");
    expect(body.document).toMatchObject({
      link: "https://cdn.example.com/b.pdf",
      filename: "b.pdf",
    });
  });

  it("omits caption when not provided (video)", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.vid" }] }));
    const { metaProvider } = await import("./meta");

    await metaProvider.sendMedia({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      mediaType: "video",
      link: "https://cdn.example.com/c.mp4",
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.type).toBe("video");
    expect(body.video).toEqual({ link: "https://cdn.example.com/c.mp4" });
  });
});
