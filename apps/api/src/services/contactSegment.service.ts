import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  computeAttribution,
  type SourceAttribution,
} from "./leadSourceAttribution";

// =====================================================================
// Contact Segments — saved audiences defined by lead source. The canonical
// lead-source list is the single source of truth for "where the lead came
// from"; channels (chat widget, meta ads, IG, AI calling, email/SMS) stamp
// Contact.source, and segments slice the audience by those values.
// (Distinct from segment.service.ts, which builds ad-hoc AI filter specs.)
// normalizeSources is pure + unit-tested.
// =====================================================================

export const LEAD_SOURCES = [
  "WEBSITE",
  "META_ADS",
  "INSTAGRAM_ADS",
  "WEBSITE_FORM",
  "LEAD_PORTAL",
  "WEBSITE_CHATBOT",
  "AI_CALLING",
  "EMAIL_MARKETING",
  "SMS_MARKETING",
  "WHATSAPP",
  "CTWA",
  "INSTAGRAM",
  "FACEBOOK",
  "WEBCHAT",
  "MANUAL",
  "IMPORT",
  "API",
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

/** Pure: keep only valid lead sources, uppercased + deduped, order preserved. */
export function normalizeSources(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = LEAD_SOURCES as readonly string[];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const s = v.trim().toUpperCase();
    if (!valid.includes(s) || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

export interface SegmentPublic {
  id: string;
  name: string;
  description: string | null;
  sources: string[];
  matchCount: number;
  createdAt: string;
  updatedAt: string;
}

interface SegmentRow {
  id: string;
  name: string;
  description: string | null;
  sources: string[];
  createdAt: Date;
  updatedAt: Date;
}

/** Count contacts that match a source filter ([] = all contacts in the tenant). */
export async function countMatches(tenantId: string, sources: string[]): Promise<number> {
  const where: { tenantId: string; source?: { in: string[] } } = { tenantId };
  if (sources.length > 0) where.source = { in: sources };
  return prisma.contact.count({ where });
}

export interface SourceBucket {
  source: string;
  count: number;
}

/** Contacts grouped by lead source (null → UNKNOWN), highest count first. */
export async function getSourceBreakdown(tenantId: string): Promise<SourceBucket[]> {
  // Prisma's groupBy overloads are finicky without orderBy; cast the call to
  // sidestep the union resolution (the shape we read back is stable).
  const groupBy = prisma.contact.groupBy as unknown as (args: {
    by: ["source"];
    where: { tenantId: string };
    _count: { _all: true };
  }) => Promise<Array<{ source: string | null; _count: { _all: number } }>>;
  const rows = await groupBy({ by: ["source"], where: { tenantId }, _count: { _all: true } });
  return rows
    .map((r) => ({ source: r.source ?? "UNKNOWN", count: r._count._all }))
    .sort((a, b) => b.count - a.count);
}

/**
 * Per-source conversion attribution: how many leads each lead source produced
 * and how many of those were won, so operators can see which sources convert
 * (not just which produce volume). Leads carry no source of their own — it is
 * inherited from the owning contact.
 */
export async function getSourceAttribution(tenantId: string): Promise<SourceAttribution[]> {
  const leads = await prisma.lead.findMany({
    where: { tenantId },
    select: { status: true, contact: { select: { source: true } } },
  });
  return computeAttribution(
    leads.map((l) => ({ source: l.contact?.source ?? null, status: l.status })),
  );
}

async function toPublic(tenantId: string, row: SegmentRow): Promise<SegmentPublic> {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    sources: row.sources,
    matchCount: await countMatches(tenantId, row.sources),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listSegments(tenantId: string): Promise<SegmentPublic[]> {
  const rows = await prisma.segment.findMany({ where: { tenantId }, orderBy: { updatedAt: "desc" } });
  return Promise.all(rows.map((r) => toPublic(tenantId, r)));
}

async function findScoped(tenantId: string, id: string): Promise<SegmentRow> {
  const row = await prisma.segment.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Segment not found.");
  }
  return row;
}

export async function getSegment(tenantId: string, id: string): Promise<SegmentPublic> {
  return toPublic(tenantId, await findScoped(tenantId, id));
}

export interface SegmentInput {
  name: string;
  description?: string | null;
  sources?: unknown;
}

export async function createSegment(tenantId: string, input: SegmentInput): Promise<SegmentPublic> {
  const row = await prisma.segment.create({
    data: {
      tenantId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      sources: normalizeSources(input.sources),
    },
  });
  return toPublic(tenantId, row);
}

export async function updateSegment(
  tenantId: string,
  id: string,
  input: Partial<SegmentInput>,
): Promise<SegmentPublic> {
  await findScoped(tenantId, id);
  const data: { name?: string; description?: string | null; sources?: string[] } = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.sources !== undefined) data.sources = normalizeSources(input.sources);
  const row = await prisma.segment.update({ where: { id }, data });
  return toPublic(tenantId, row);
}

export async function deleteSegment(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.segment.delete({ where: { id } });
}
