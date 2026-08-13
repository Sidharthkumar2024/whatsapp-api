import { describe, expect, it } from "vitest";
import { resolveSendKind, previewText } from "./inboxFormat";

describe("resolveSendKind", () => {
  it("accepts the server-supported image/video/document MIME types", () => {
    expect(resolveSendKind("image/jpeg")).toBe("image");
    expect(resolveSendKind("image/png")).toBe("image");
    expect(resolveSendKind("video/mp4")).toBe("video");
    expect(resolveSendKind("application/pdf")).toBe("document");
    expect(resolveSendKind("text/plain")).toBe("document");
    expect(
      resolveSendKind("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    ).toBe("document");
  });

  it("rejects types the server would 400 on (so the UI can warn early)", () => {
    // Regression: audio, csv, GIF/WebP/HEIC, and empty MIME must NOT be
    // mislabelled "document" — the server rejects them, so we return null.
    expect(resolveSendKind("audio/ogg")).toBeNull();
    expect(resolveSendKind("text/csv")).toBeNull();
    expect(resolveSendKind("image/gif")).toBeNull();
    expect(resolveSendKind("image/webp")).toBeNull();
    expect(resolveSendKind("")).toBeNull();
    expect(resolveSendKind("application/octet-stream")).toBeNull();
  });
});

describe("previewText", () => {
  it("labels media messages like WhatsApp, with caption when present", () => {
    expect(previewText({ content: "", mediaType: "image" })).toBe("📷 Photo");
    expect(previewText({ content: "beach", mediaType: "image" })).toBe("📷 beach");
    expect(previewText({ content: "", mediaType: "video" })).toBe("🎥 Video");
    expect(previewText({ content: "report.pdf", mediaType: "document" })).toBe("📄 report.pdf");
  });

  it("collapses a location message to its label line (not the raw URL)", () => {
    expect(
      previewText({ content: "📍 Cafe\nhttps://www.google.com/maps/search/?api=1&query=19,72" }),
    ).toBe("📍 Cafe");
  });

  it("passes plain text through", () => {
    expect(previewText({ content: "hello there", mediaType: null })).toBe("hello there");
  });
});
