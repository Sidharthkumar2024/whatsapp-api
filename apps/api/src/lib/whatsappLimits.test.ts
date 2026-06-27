import { describe, expect, it } from "vitest";
import {
  WA_LIMITS,
  WA_MEDIA,
  validateButtonsMessage,
  validateListMessage,
  validateMediaUpload,
  validateTextMessage,
} from "@nexaflow/shared";

describe("WA_LIMITS", () => {
  it("encodes Meta's interactive limits", () => {
    expect(WA_LIMITS.list.headerText).toBe(60);
    expect(WA_LIMITS.list.bodyText).toBe(1024);
    expect(WA_LIMITS.list.buttonText).toBe(20);
    expect(WA_LIMITS.list.rowTitle).toBe(24);
    expect(WA_LIMITS.list.rowsTotal).toBe(10);
    expect(WA_LIMITS.buttons.buttons).toBe(3);
    expect(WA_LIMITS.text.body).toBe(4096);
  });
});

describe("validateListMessage", () => {
  const valid = (): Parameters<typeof validateListMessage>[0] => ({
    headerText: "Welcome",
    bodyText: "Choose an option",
    buttonText: "Open menu",
    sections: [{ title: "Main", rows: [{ title: "Explore", description: "See services" }] }],
  });

  it("passes a valid list", () => {
    expect(validateListMessage(valid())).toEqual([]);
  });
  it("flags an over-long header and button text", () => {
    const m = valid();
    m.headerText = "x".repeat(61);
    m.buttonText = "y".repeat(21);
    const errs = validateListMessage(m);
    expect(errs.some((e) => /header.*61\/60/i.test(e))).toBe(true);
    expect(errs.some((e) => /button text.*21\/20/i.test(e))).toBe(true);
  });
  it("flags more than 10 options and a too-long row title", () => {
    const m = valid();
    m.sections = [
      { rows: Array.from({ length: 11 }, (_, i) => ({ title: `Row ${i}` })) },
    ];
    const errs = validateListMessage(m);
    expect(errs.some((e) => /Too many list options \(11\/10\)/.test(e))).toBe(true);
    const m2 = valid();
    m2.sections[0].rows[0].title = "z".repeat(25);
    expect(validateListMessage(m2).some((e) => /title is 25\/24/.test(e))).toBe(true);
  });
  it("requires body, button, and at least one option", () => {
    const errs = validateListMessage({ bodyText: "", buttonText: "", sections: [] });
    expect(errs).toContain("List body is required.");
    expect(errs).toContain("List button text is required.");
    expect(errs).toContain("Add at least one list option.");
  });
});

describe("validateButtonsMessage", () => {
  it("passes a valid reply-buttons message", () => {
    expect(
      validateButtonsMessage({ bodyText: "Pick one", buttons: [{ title: "Yes" }, { title: "No" }] }),
    ).toEqual([]);
  });
  it("flags >3 buttons and over-long titles", () => {
    const errs = validateButtonsMessage({
      bodyText: "x",
      buttons: [{ title: "a" }, { title: "b" }, { title: "c" }, { title: "d".repeat(21) }],
    });
    expect(errs.some((e) => /Too many buttons \(4\/3\)/.test(e))).toBe(true);
    expect(errs.some((e) => /Button 4 title is 21\/20/.test(e))).toBe(true);
  });
});

describe("validateTextMessage", () => {
  it("requires text and caps at 4096", () => {
    expect(validateTextMessage("")).toContain("Message text is required.");
    expect(validateTextMessage("x".repeat(4097)).some((e) => /4097\/4096/.test(e))).toBe(true);
    expect(validateTextMessage("hello")).toEqual([]);
  });
});

describe("validateMediaUpload", () => {
  it("accepts an allowed image within size", () => {
    expect(validateMediaUpload("image", "image/png", 2 * 1024 * 1024)).toEqual([]);
  });
  it("rejects a disallowed mime type", () => {
    const errs = validateMediaUpload("image", "image/gif", 1000);
    expect(errs.some((e) => /not allowed/i.test(e))).toBe(true);
  });
  it("rejects an over-size file using the per-kind cap", () => {
    const errs = validateMediaUpload("image", "image/png", WA_MEDIA.image.maxBytes + 1);
    expect(errs.some((e) => /max 5MB/.test(e))).toBe(true);
    // documents allow much larger
    expect(validateMediaUpload("document", "application/pdf", 50 * 1024 * 1024)).toEqual([]);
  });
  it("rejects an empty file", () => {
    expect(validateMediaUpload("video", "video/mp4", 0)).toContain("File is empty.");
  });
});
