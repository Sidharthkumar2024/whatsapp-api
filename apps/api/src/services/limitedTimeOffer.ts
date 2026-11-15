// =====================================================================
// Limited-time offer templates (ADR-075) — pure rules, no DB.
//
// Authoring: Marketing only; header none / image / video; no footer; body
// ≤600 characters; a short offer line (≤16) with an optional countdown;
// buttons are an optional copy-code button followed by exactly one website
// button with a fixed link.
//
// Sending: Meta needs the countdown end time and the coupon code with every
// send, plus the header media. offerSendComponents builds those parts; the
// caller passes them to the provider next to the body values.
// =====================================================================
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { normalizeHeaderType, type TemplateButton } from "./whatsappTemplate.service";

export const LTO_TYPE = "LIMITED_TIME_OFFER";
export const LTO_LIMITS = { body: 600, offerText: 16, coupon: 15, maxDays: 90 } as const;

export interface OfferSettings {
  text: string;
  hasExpiration: boolean;
}

/** Values chosen at send time. expiresAt is an ISO string. */
export interface OfferValues {
  expiresAt?: string | null;
  couponCode?: string | null;
}

const bad = (msg: string): never => {
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, msg);
};

export function isOfferTemplate(t: { templateType?: string | null }): boolean {
  return t.templateType === LTO_TYPE;
}

/** Check an offer template before it is saved. Returns the cleaned settings. */
export function validateOfferTemplate(t: {
  category: string;
  headerType?: string | null;
  bodyText: string;
  footerText?: string | null;
  buttons: TemplateButton[];
  offer: unknown;
}): OfferSettings {
  if (t.category !== "MARKETING") bad("Limited-time offers must be Marketing templates.");
  const header = normalizeHeaderType(t.headerType);
  if (header !== "NONE" && header !== "IMAGE" && header !== "VIDEO") bad("A limited-time offer can have an image or video header, or none.");
  if (t.footerText?.trim()) bad("Limited-time offers can't have a footer.");
  if (t.bodyText.length > LTO_LIMITS.body) bad(`The offer message must be ${LTO_LIMITS.body} characters or fewer.`);
  const raw = (t.offer ?? {}) as Record<string, unknown>;
  const text = String(raw.text ?? "").trim();
  if (!text) bad("Add the offer line, for example \"Ends soon!\".");
  if (text.length > LTO_LIMITS.offerText) bad(`The offer line must be ${LTO_LIMITS.offerText} characters or fewer.`);
  const urls = t.buttons.filter((b) => b.type === "URL");
  const codes = t.buttons.filter((b) => b.type === "COPY_CODE");
  if (t.buttons.length !== urls.length + codes.length) bad("A limited-time offer can only have a copy-code button and a website button.");
  if (urls.length !== 1) bad("A limited-time offer needs exactly one website button.");
  if (codes.length > 1) bad("Only one copy-code button is allowed.");
  if (codes.length === 1 && t.buttons[0].type !== "COPY_CODE") bad("Put the copy-code button before the website button.");
  if (/\{\{/.test(urls[0].url ?? "")) bad("Use a fixed link for the website button of a limited-time offer.");
  return { text, hasExpiration: raw.hasExpiration !== false };
}

/** Read the stored settings (null for other templates or bad data). */
export function readOffer(t: { templateType?: string | null; offer?: unknown }): OfferSettings | null {
  if (!isOfferTemplate(t)) return null;
  const raw = (t.offer ?? {}) as Record<string, unknown>;
  const text = typeof raw.text === "string" ? raw.text : "";
  return text ? { text, hasExpiration: raw.hasExpiration !== false } : null;
}

/** Clean send-time values; throws a plain-language 400 when unusable. */
export function cleanOfferValues(
  t: { templateType?: string | null; offer?: unknown; buttons?: unknown },
  values: OfferValues | null | undefined,
  now = Date.now(),
): OfferValues {
  const offer = readOffer(t);
  if (!offer) bad("This template is not a limited-time offer.");
  const out: OfferValues = {};
  if (offer!.hasExpiration) {
    const at = Date.parse(String(values?.expiresAt ?? ""));
    if (!Number.isFinite(at)) bad("Choose when the offer ends.");
    if (at <= now + 60_000) bad("The offer must end after the message is sent.");
    if (at > now + LTO_LIMITS.maxDays * 86_400_000) bad(`The offer can end at most ${LTO_LIMITS.maxDays} days from now.`);
    out.expiresAt = new Date(at).toISOString();
  }
  const buttons = Array.isArray(t.buttons) ? (t.buttons as TemplateButton[]) : [];
  const copy = buttons.find((b) => b.type === "COPY_CODE");
  if (copy) {
    const code = String(values?.couponCode ?? copy.offerCode ?? "").trim();
    if (!/^[A-Za-z0-9_-]{1,15}$/.test(code)) bad("The coupon code must be 1 to 15 letters, numbers, - or _.");
    out.couponCode = code;
  }
  return out;
}

export function offerExpired(values: OfferValues | null | undefined, now = Date.now()): boolean {
  return !!values?.expiresAt && Date.parse(values.expiresAt) <= now;
}

/**
 * Send-time parts besides the body values: header media, the countdown end
 * and the coupon code. Throws when the values are unusable (including an
 * offer that has already ended).
 */
export function offerSendComponents(
  t: { templateType?: string | null; offer?: unknown; buttons?: unknown; headerType?: string | null; headerMediaUrl?: string | null },
  values: OfferValues | null | undefined,
  now = Date.now(),
): Array<Record<string, unknown>> {
  const clean = cleanOfferValues(t, values, now);
  const parts: Array<Record<string, unknown>> = [];
  const header = normalizeHeaderType(t.headerType);
  if (header === "IMAGE" || header === "VIDEO") {
    if (!/^https:\/\/\S+$/.test(t.headerMediaUrl ?? "")) bad("The offer's header needs a public https image or video link.");
    const kind = header === "IMAGE" ? "image" : "video";
    parts.push({ type: "header", parameters: [{ type: kind, [kind]: { link: t.headerMediaUrl } }] });
  }
  if (clean.expiresAt) {
    parts.push({
      type: "limited_time_offer",
      parameters: [{ type: "limited_time_offer", limited_time_offer: { expiration_time_ms: Date.parse(clean.expiresAt) } }],
    });
  }
  const buttons = Array.isArray(t.buttons) ? (t.buttons as TemplateButton[]) : [];
  const index = buttons.findIndex((b) => b.type === "COPY_CODE");
  if (index >= 0) {
    parts.push({ type: "button", sub_type: "copy_code", index, parameters: [{ type: "coupon_code", coupon_code: clean.couponCode }] });
  }
  return parts;
}
