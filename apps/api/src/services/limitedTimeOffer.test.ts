import { describe, expect, it } from "vitest";
import { cleanOfferValues, offerExpired, offerSendComponents, validateOfferTemplate } from "./limitedTimeOffer";
import { buildMetaTemplatePayload, mapMetaTemplate, type TemplateButton } from "./whatsappTemplate.service";
import { templateComponents } from "./whatsapp/providers/templateComponents";
import { campaignTemplateIssue } from "./campaign.service";

const NOW = Date.parse("2026-11-13T10:00:00Z");
const buttons: TemplateButton[] = [
  { type: "COPY_CODE", text: "Copy code", offerCode: "SAVE10" },
  { type: "URL", text: "Shop now", url: "https://shop.example/sale" },
];
const base = { category: "MARKETING", headerType: "IMAGE", bodyText: "Hi {{1}}, 20% off everything!", footerText: null, buttons, offer: { text: "Ends soon!", hasExpiration: true } };
const tpl = { templateType: "LIMITED_TIME_OFFER", offer: { text: "Ends soon!", hasExpiration: true }, buttons, headerType: "IMAGE", headerMediaUrl: "https://cdn.example/sale.jpg" };

describe("validateOfferTemplate", () => {
  it("accepts a well-formed offer", () => {
    expect(validateOfferTemplate(base)).toEqual({ text: "Ends soon!", hasExpiration: true });
  });
  it.each([
    [{ category: "UTILITY" }, /Marketing/],
    [{ headerType: "TEXT" }, /image or video/],
    [{ footerText: "Reply STOP" }, /footer/],
    [{ bodyText: "x".repeat(601) }, /600/],
    [{ offer: { text: "" } }, /offer line/],
    [{ offer: { text: "This is far too long" } }, /16/],
    [{ buttons: [buttons[0]] }, /exactly one website/],
    [{ buttons: [buttons[1], buttons[0]] }, /before the website/],
    [{ buttons: [...buttons, { type: "QUICK_REPLY", text: "Hi" }] }, /only have/],
    [{ buttons: [buttons[0], { type: "URL", text: "Go", url: "https://x.example/{{1}}" }] }, /fixed link/],
  ])("refuses %o", (patch, msg) => {
    expect(() => validateOfferTemplate({ ...base, ...patch } as typeof base)).toThrow(msg);
  });
});

describe("send values", () => {
  it("needs a future end within 90 days and a clean coupon", () => {
    expect(() => cleanOfferValues(tpl, {}, NOW)).toThrow(/Choose when/);
    expect(() => cleanOfferValues(tpl, { expiresAt: "2026-11-13T10:00:30Z" }, NOW)).toThrow(/after the message is sent/);
    expect(() => cleanOfferValues(tpl, { expiresAt: "2027-03-01T00:00:00Z" }, NOW)).toThrow(/90 days/);
    expect(() => cleanOfferValues(tpl, { expiresAt: "2026-11-20T00:00:00Z", couponCode: "BAD CODE!" }, NOW)).toThrow(/coupon/);
    expect(cleanOfferValues(tpl, { expiresAt: "2026-11-20T00:00:00Z" }, NOW)).toEqual({ expiresAt: "2026-11-20T00:00:00.000Z", couponCode: "SAVE10" });
  });
  it("skips the end time when the offer has no countdown", () => {
    expect(cleanOfferValues({ ...tpl, offer: { text: "Sale", hasExpiration: false } }, { couponCode: "X1" }, NOW)).toEqual({ couponCode: "X1" });
  });
  it("builds header, countdown and coupon parts for Meta", () => {
    const parts = offerSendComponents(tpl, { expiresAt: "2026-11-20T00:00:00Z", couponCode: "FEST25" }, NOW);
    expect(parts).toEqual([
      { type: "header", parameters: [{ type: "image", image: { link: "https://cdn.example/sale.jpg" } }] },
      { type: "limited_time_offer", parameters: [{ type: "limited_time_offer", limited_time_offer: { expiration_time_ms: Date.parse("2026-11-20T00:00:00Z") } }] },
      { type: "button", sub_type: "copy_code", index: 0, parameters: [{ type: "coupon_code", coupon_code: "FEST25" }] },
    ]);
    expect(templateComponents({ bodyParams: ["Asha"], extraComponents: parts }).components?.[0]).toEqual({ type: "body", parameters: [{ type: "text", text: "Asha" }] });
    expect(templateComponents({ bodyParams: ["Asha"], extraComponents: parts }).components).toHaveLength(4);
  });
  it("refuses a media header without a public https link", () => {
    expect(() => offerSendComponents({ ...tpl, headerMediaUrl: null }, { expiresAt: "2026-11-20T00:00:00Z" }, NOW)).toThrow(/https/);
  });
  it("knows when an offer has ended", () => {
    expect(offerExpired({ expiresAt: "2026-11-13T09:59:00Z" }, NOW)).toBe(true);
    expect(offerExpired({ expiresAt: "2026-11-13T10:01:00Z" }, NOW)).toBe(false);
    expect(offerExpired({}, NOW)).toBe(false);
  });
});

describe("Meta authoring and sync", () => {
  it("puts the offer component right after the body", () => {
    const p = buildMetaTemplatePayload({ name: "fest", language: "en", category: "MARKETING", headerType: "NONE", bodyText: "Sale!", buttons, templateType: "LIMITED_TIME_OFFER", offer: { text: "Ends soon!", hasExpiration: true } });
    expect(p.components.map((c) => c.type)).toEqual(["BODY", "limited_time_offer", "BUTTONS"]);
    expect(p.components[1]).toEqual({ type: "limited_time_offer", limited_time_offer: { text: "Ends soon!", has_expiration: true } });
  });
  it("leaves other templates unchanged", () => {
    const p = buildMetaTemplatePayload({ name: "x", language: "en", category: "MARKETING", bodyText: "Hi", offer: { text: "nope" } });
    expect(p.components.map((c) => c.type)).toEqual(["BODY"]);
  });
  it("recognises an offer template synced from Meta", () => {
    const m = mapMetaTemplate({ name: "fest", language: "en", category: "MARKETING", status: "APPROVED", components: [
      { type: "BODY", text: "Sale!" },
      { type: "LIMITED_TIME_OFFER", limited_time_offer: { text: "Ends soon!", has_expiration: true } },
      { type: "BUTTONS", buttons: [{ type: "COPY_CODE", example: "SAVE10" }, { type: "URL", text: "Shop", url: "https://s.example" }] },
    ] });
    expect(m.templateType).toBe("LIMITED_TIME_OFFER");
    expect(m.offer).toEqual({ text: "Ends soon!", hasExpiration: true });
  });
});

describe("campaignTemplateIssue with offers", () => {
  const approved = { ...tpl, status: "APPROVED", bodyText: "Sale for {{1}}" };
  it("refuses offers on paths that can't send them", () => {
    expect(campaignTemplateIssue(approved, ["Asha"])).toMatch(/one-time broadcast/);
  });
  it("checks the offer values when given", () => {
    expect(campaignTemplateIssue(approved, ["Asha"], null, NOW)).toMatch(/Choose when/);
    expect(campaignTemplateIssue(approved, ["Asha"], { expiresAt: "2026-11-20T00:00:00Z" }, NOW)).toBeNull();
  });
  it("is unchanged for other templates", () => {
    expect(campaignTemplateIssue({ status: "APPROVED", bodyText: "Hi {{1}}" }, ["Asha"])).toBeNull();
  });
});
