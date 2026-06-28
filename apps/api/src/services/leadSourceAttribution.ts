import { LeadStatus } from "@nexaflow/shared";

// =====================================================================
// Lead-source attribution — pure aggregation of leads by where the contact
// came from (Contact.source), classified into won / lost / open so operators
// can see which sources actually convert, not just which produce volume.
// Kept dependency-free (no prisma) so the conversion math is unit-tested in
// isolation; contactSegment.service feeds it rows from the DB.
// =====================================================================

/** A CLOSED_WON lead is a conversion. */
export const WON_STATUSES: string[] = [LeadStatus.CLOSED_WON];
/** Dead leads — explicitly lost or a failed negotiation. */
export const LOST_STATUSES: string[] = [
  LeadStatus.CLOSED_LOST,
  LeadStatus.NEGOTIATION_FAILED,
];

export type LeadOutcome = "won" | "lost" | "open";

export interface AttributionLeadRow {
  source: string | null;
  status: string;
}

export interface SourceAttribution {
  source: string;
  leads: number;
  won: number;
  lost: number;
  open: number;
  /** won / leads in [0,1]; 0 when there are no leads. Rounded to 4 dp. */
  conversionRate: number;
}

/** Bucket a lead status into the won/lost/open funnel stage. */
export function classifyLead(status: string): LeadOutcome {
  if (WON_STATUSES.includes(status)) return "won";
  if (LOST_STATUSES.includes(status)) return "lost";
  return "open";
}

/**
 * Aggregate raw lead rows into per-source attribution, sorted by wins desc
 * (then leads desc, then source name for a stable order). A null source folds
 * into "UNKNOWN".
 */
export function computeAttribution(rows: AttributionLeadRow[]): SourceAttribution[] {
  const map = new Map<string, { leads: number; won: number; lost: number; open: number }>();
  for (const r of rows) {
    const source = r.source ?? "UNKNOWN";
    const agg = map.get(source) ?? { leads: 0, won: 0, lost: 0, open: 0 };
    agg.leads += 1;
    agg[classifyLead(r.status)] += 1;
    map.set(source, agg);
  }

  const out: SourceAttribution[] = [];
  for (const [source, a] of map) {
    out.push({
      source,
      leads: a.leads,
      won: a.won,
      lost: a.lost,
      open: a.open,
      conversionRate: a.leads === 0 ? 0 : Math.round((a.won / a.leads) * 10000) / 10000,
    });
  }
  out.sort((x, y) => y.won - x.won || y.leads - x.leads || x.source.localeCompare(y.source));
  return out;
}
