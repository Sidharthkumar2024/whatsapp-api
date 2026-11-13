/**
 * Per-recipient template values for campaigns.
 *
 * Each template variable is either a fixed value (same for everyone), a
 * contact field token, or a CSV column:
 *   {{contact.name}} {{contact.first_name}} {{contact.phone}} {{contact.field:<key>}}
 *   audience.recipientParams["<digits>"][i]   (from an uploaded CSV, by phone)
 * A CSV value wins over the token/fixed value at the same position. Empty
 * results become "-" because Meta rejects blank template parameters.
 */
import { prisma } from "@nexaflow/db";
import type { CampaignAudience } from "./campaign.service";

export interface PersonalizableAudience {
  bodyParams?: string[];
  recipientParams?: Record<string, string[]>;
}

export interface RecipientDetails { phoneNumber: string; name?: string | null; customFields?: string | null }

const TOKEN = /^\{\{contact\.(name|first_name|phone|field:([a-z0-9_]{1,64}))\}\}$/i;

export const phoneKey = (phone: string) => phone.replace(/[^0-9]/g, "");

export function needsPersonalization(a: PersonalizableAudience): boolean {
  return Boolean(a.recipientParams && Object.keys(a.recipientParams).length) || (a.bodyParams ?? []).some((v) => TOKEN.test(v.trim()));
}

function oneLine(v: unknown): string {
  const s = String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 1024);
  return s || "-";
}

/** Pure: the template values for one recipient. */
export function personalizeParams(a: PersonalizableAudience, c: RecipientDetails): string[] | undefined {
  if (!a.bodyParams?.length) return a.bodyParams;
  let fields: Record<string, unknown> = {};
  if (c.customFields) {
    try { fields = JSON.parse(c.customFields) as Record<string, unknown>; } catch { fields = {}; }
  }
  const csv = a.recipientParams?.[phoneKey(c.phoneNumber)];
  return a.bodyParams.map((value, i) => {
    const fromCsv = csv?.[i];
    if (fromCsv !== undefined && String(fromCsv).trim() !== "") return oneLine(fromCsv);
    const m = value.trim().match(TOKEN);
    if (!m) return value;
    const what = m[1].toLowerCase();
    const realName = c.name && c.name !== c.phoneNumber ? c.name : "";
    if (what === "name") return oneLine(realName || "there");
    if (what === "first_name") return oneLine(realName.split(/\s+/)[0] || "there");
    if (what === "phone") return oneLine(c.phoneNumber);
    return oneLine(fields[m[2]]);
  });
}

/** Names and custom fields for the recipients, only when a campaign needs them. */
export async function loadRecipientDetails(tenantId: string, ids: string[]): Promise<Map<string, RecipientDetails>> {
  const out = new Map<string, RecipientDetails>();
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await prisma.contact.findMany({
      where: { tenantId, id: { in: ids.slice(i, i + 1000) } },
      select: { id: true, phoneNumber: true, name: true, customFields: true },
    });
    for (const r of rows) out.set(r.id, r);
  }
  return out;
}

/** Pure: Meta's daily limit on new conversations for a messaging tier, or null when unlimited/unknown. */
export function tierDailyLimit(tier: string | null | undefined): number | null {
  const m = (tier ?? "").toUpperCase().match(/TIER_(\d+)(K)?/);
  if (!m) return null;
  return Number(m[1]) * (m[2] ? 1000 : 1);
}

/** How many people an audience reaches now, and how many it leaves out (opted out or not on WhatsApp). */
export async function countAudience(
  tenantId: string,
  audience: CampaignAudience,
): Promise<{ count: number; excluded: number }> {
  const [{ resolveAudience, recordedCampaignOptIn }, { specToWhere }] = await Promise.all([import("./campaign.service"), import("./segment.service")]);
  if (audience.allContacts) {
    const [count, total] = await Promise.all([
      prisma.contact.count({ where: { tenantId, ...recordedCampaignOptIn } }),
      prisma.contact.count({ where: { tenantId } }),
    ]);
    return { count, excluded: Math.max(0, total - count) };
  }
  const eligible = (await resolveAudience(tenantId, audience)).length;
  let total = eligible;
  if (audience.filterSpec) {
    total = await prisma.contact.count({ where: specToWhere(tenantId, audience.filterSpec) });
  } else if (audience.groupIds?.length || audience.contactIds?.length) {
    const ids = new Set(audience.contactIds ?? []);
    if (audience.groupIds?.length) {
      const members = await prisma.contactGroupMember.findMany({ where: { tenantId, groupId: { in: audience.groupIds } }, select: { contactId: true } });
      for (const m of members) ids.add(m.contactId);
    }
    total = ids.size;
  }
  return { count: eligible, excluded: Math.max(0, total - eligible) };
}
