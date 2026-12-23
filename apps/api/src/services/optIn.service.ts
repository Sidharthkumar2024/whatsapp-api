/**
 * WhatsApp opt-in: where and when a contact agreed to hear from the business.
 *
 * Sources (Contact.optInSource):
 *   inbound_message  the customer messaged first (recorded once, never clears an opt-out)
 *   replied_start    sent START (or a listed keyword) after opting out
 *   widget           ticked the consent box on the website chat button
 *   link / link:<ref> opened an opt-in wa.me link or QR code
 *   website_form, checkout, in_store, qr_code, manual, imported, api, other
 *                    recorded by the team, an import, or the API
 *
 * Explicit opt-ins (everything except inbound_message) also clear an earlier
 * opt-out, start "Opt-in" chatbots and emit CONTACT_OPTED_IN.
 */
import { prisma, type Prisma } from "@nexaflow/db";

export const OPT_IN_SOURCES = {
  inbound_message: "Messaged you first",
  replied_start: "Replied START",
  widget: "Website chat button",
  link: "Opt-in link or QR",
  website_form: "Website form",
  checkout: "Checkout or order",
  in_store: "In store",
  qr_code: "QR code or click-to-chat",
  manual: "Added by hand",
  imported: "Imported list",
  api: "API",
  other: "Other",
} as const;

/** Sources the team can pick when adding a contact or importing. */
export const MANUAL_OPT_IN_SOURCES = ["website_form", "checkout", "in_store", "qr_code", "manual", "imported", "other"] as const;

const START_KEYWORDS = new Set([
  "START", "SUBSCRIBE", "RESUME", "UNSTOP", "OPTIN", "OPT IN", "OPT-IN",
  "चालू", "शुरू", "शुरू करो",
]);

export const OPT_OUT_KEYWORDS = new Set([
  "STOP", "STOP ALL", "STOPALL", "UNSUBSCRIBE", "UNSUB", "CANCEL", "OPTOUT", "OPT OUT", "OPT-OUT",
  "बंद", "बंद करो", "रोको",
]);

export function isOptOutKeyword(text: string | null | undefined): boolean {
  return OPT_OUT_KEYWORDS.has((text ?? "").trim().toUpperCase());
}

/** Pure: an explicit opt-in carried by an inbound message, if any. */
export function detectInboundOptIn(text: string | null | undefined): { source: string } | null {
  const raw = (text ?? "").trim();
  if (!raw) return null;
  if (START_KEYWORDS.has(raw.toUpperCase())) return { source: "replied_start" };
  if (/(^|\s)#optin-web(\s|$)/i.test(raw)) return { source: "widget" };
  const link = raw.match(/(?:^|\s)#optin(?:-([a-z0-9_-]{1,40}))?(?:\s|$)/i);
  if (link) return { source: link[1] ? `link:${link[1].toLowerCase()}` : "link" };
  return null;
}

/** Pure: label for any stored source, including link:<ref>. */
export function optInSourceLabel(source: string | null | undefined): string | null {
  if (!source) return null;
  if (source.startsWith("link:")) return `Opt-in link (${source.slice(5)})`;
  return (OPT_IN_SOURCES as Record<string, string>)[source] ?? source;
}

type Db = Pick<Prisma.TransactionClient, "contact">;

/**
 * Records an opt-in. Returns whether the contact was re-subscribed (an earlier
 * opt-out cleared) and whether anything changed.
 */
export async function recordOptIn(args: {
  tenantId: string; contactId: string; source: string; at?: Date; db?: Db;
}): Promise<{ changed: boolean; resubscribed: boolean }> {
  const db = args.db ?? prisma;
  const at = args.at ?? new Date();
  const where = { id: args.contactId, tenantId: args.tenantId };
  if (args.source === "inbound_message") {
    // Implicit: only the first time, and never over an opt-out.
    const r = await db.contact.updateMany({
      where: { ...where, optedOut: false, optedInAt: null },
      data: { optedInAt: at, optInSource: "inbound_message" },
    });
    return { changed: r.count > 0, resubscribed: false };
  }
  const resub = await db.contact.updateMany({
    where: { ...where, optedOut: true },
    data: { optedOut: false, optedOutAt: null, optedInAt: at, optInSource: args.source },
  });
  if (resub.count > 0) return { changed: true, resubscribed: true };
  const r = await db.contact.updateMany({ where, data: { optedInAt: at, optInSource: args.source } });
  return { changed: r.count > 0, resubscribed: false };
}

export type RecordedInboundOptIn = { source: string; changed: boolean; resubscribed: boolean };

/** Follow-ups for consent that has already committed with its inbound message. */
export async function notifyInboundOptIn(args: { tenantId: string; contactId: string; consent: RecordedInboundOptIn }) {
  const { source, changed, resubscribed } = args.consent;
  if (source === "inbound_message" || !changed) return;
  const [{ dispatchFlowTriggers }, { emitWebhookEvent }] = await Promise.all([
    import("./flow/flowTrigger.service"),
    import("./webhook.service"),
  ]);
  void dispatchFlowTriggers({
    tenantId: args.tenantId, trigger: "opt_in", contactId: args.contactId,
    initialVars: { consentSource: source },
  });
  void emitWebhookEvent(args.tenantId, "CONTACT_OPTED_IN", {
    contactId: args.contactId, source, resubscribed,
  });
}

/**
 * After an inbound message is stored: record an explicit opt-in it carries,
 * or the implicit first-message opt-in. Explicit ones start Opt-in chatbots
 * and notify webhooks. Never throws — consent bookkeeping must not break
 * message handling.
 */
export async function handleInboundOptIn(args: { tenantId: string; contactId: string; text: string | null | undefined; at?: Date }) {
  try {
    const explicit = detectInboundOptIn(args.text);
    const result = await recordOptIn({
      tenantId: args.tenantId, contactId: args.contactId, source: explicit?.source ?? "inbound_message", at: args.at,
    });
    await notifyInboundOptIn({ ...args, consent: { source: explicit?.source ?? "inbound_message", ...result } });
    return { explicit: explicit?.source ?? null, ...result };
  } catch (err) {
    console.warn("[opt-in] could not record", (err as Error).message);
    return null;
  }
}
