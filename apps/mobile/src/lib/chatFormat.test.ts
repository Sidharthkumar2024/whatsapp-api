import { appendEmoji, conversationPreview, messageDayLabel } from "./chatFormat";

it("formats outbound text and media previews", () => {
  expect(conversationPreview({ direction: "OUTBOUND", content: "On my way" })).toBe("You: On my way");
  expect(conversationPreview({ direction: "INBOUND", mediaType: "image" })).toBe("📷 Photo");
  expect(conversationPreview({ direction: "OUTBOUND", mediaType: "document" })).toBe("You: 📄 Document");
});

it("inserts emoji without collapsing the existing draft", () => {
  expect(appendEmoji("", "👍")).toBe("👍");
  expect(appendEmoji("Thanks", "🙏")).toBe("Thanks 🙏");
  expect(appendEmoji("Thanks ", "🙏")).toBe("Thanks 🙏");
});

it("labels today, yesterday and older message groups", () => {
  const now = new Date("2026-08-20T12:00:00.000Z");
  expect(messageDayLabel("2026-08-20T08:00:00.000Z", now)).toBe("Today");
  expect(messageDayLabel("2026-08-19T08:00:00.000Z", now)).toBe("Yesterday");
  expect(messageDayLabel("2026-08-12T08:00:00.000Z", now)).toContain("12");
});
