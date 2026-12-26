import { describe, expect, it } from "vitest";
import { replyWindowOpen } from "./replyWindow";

describe("replyWindowOpen", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  it("follows WhatsApp's 24-hour rule", () => {
    expect(replyWindowOpen("WHATSAPP", "2026-12-26T00:00:00Z", now)).toBe(true);
    expect(replyWindowOpen("WHATSAPP", "2026-12-25T12:00:00Z", now)).toBe(false);
    expect(replyWindowOpen("WHATSAPP", null, now)).toBe(false);
  });
  it("leaves other channels to their own rules", () => expect(replyWindowOpen("WEBCHAT", null, now)).toBe(true));
});
