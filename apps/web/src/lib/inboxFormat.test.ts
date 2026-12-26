import { describe, expect, it } from "vitest";
import { inboxMessageText, resolveSendKind, previewText } from "./inboxFormat";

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

  it("accepts the Meta-sendable audio MIME types as 'audio' (never 'document')", () => {
    expect(resolveSendKind("audio/mpeg")).toBe("audio"); // .mp3
    expect(resolveSendKind("audio/ogg")).toBe("audio"); // WhatsApp voice notes
    expect(resolveSendKind("audio/mp4")).toBe("audio"); // .m4a
    expect(resolveSendKind("audio/aac")).toBe("audio");
    expect(resolveSendKind("audio/amr")).toBe("audio");
  });

  it("rejects types the server would 400 on (so the UI can warn early)", () => {
    // csv, GIF/WebP/HEIC, browser-recorded webm, and empty MIME must NOT be
    // mislabelled — the server rejects them, so we return null. (audio/webm is
    // what Chrome's MediaRecorder emits; Meta doesn't accept it.)
    expect(resolveSendKind("audio/webm")).toBeNull();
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
    expect(previewText({ content: "", mediaType: "audio" })).toBe("🎤 Voice message");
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

  it("shows a readable notice for provider placeholders on inbound messages", () => {
    expect(previewText({ content: "[unsupported]", direction: "INBOUND" })).toBe("Message type not supported");
    expect(inboxMessageText({ content: "[unsupported]", direction: "INBOUND" })).toContain("WhatsApp did not share");
    expect(inboxMessageText({ content: "[unsupported]", direction: "OUTBOUND" })).toBe("[unsupported]");
    expect(previewText({ content: "[unknown]", direction: "OUTBOUND" })).toBe("[unknown]");
  });
});
