// =====================================================================
// Broadcast recipients — parse + normalize raw phone numbers uploaded for a
// WhatsApp broadcast (CSV of numbers). Pure + unit-testable; the campaigns
// route persists the cleaned list into the campaign audience.
// =====================================================================

export interface NormalizeNumbersOptions {
  /** Keep duplicate numbers instead of collapsing them (default false). */
  allowDuplicates?: boolean;
  /** Hard cap on how many numbers to keep (default 100000). */
  max?: number;
}

/**
 * Normalize a list of raw recipient numbers:
 *   - coerce to string, trim, strip spaces / dashes / parens
 *   - keep a single leading "+" if present
 *   - drop anything outside E.164 length (7–15 digits)
 *   - dedupe by digits unless allowDuplicates
 * Returns the cleaned list (order preserved, capped at `max`).
 */
export function normalizeRecipientNumbers(
  raw: unknown,
  opts: NormalizeNumbersOptions = {},
): string[] {
  if (!Array.isArray(raw)) return [];
  const max = opts.max ?? 100_000;
  const out: string[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    let s = String(item ?? "").trim();
    if (!s) continue;
    const hasPlus = s.startsWith("+");
    const digits = s.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) continue;
    s = hasPlus ? `+${digits}` : digits;
    if (!opts.allowDuplicates) {
      if (seen.has(digits)) continue;
      seen.add(digits);
    }
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Split a raw CSV / pasted blob into candidate number tokens (one per line or
 * comma-separated cell), before normalization. Tolerates a header row by
 * letting normalizeRecipientNumbers drop non-numeric tokens.
 */
export function parseNumbersBlob(blob: string): string[] {
  return String(blob ?? "")
    .split(/[\r\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}
