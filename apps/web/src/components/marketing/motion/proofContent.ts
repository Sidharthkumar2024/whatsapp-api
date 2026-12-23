// Reviews, news mentions, customer logos and certificates shown on the public
// homepage. They come only from TESTIMONIAL records a Super Admin publishes in
// Website content, so nothing here can appear without a real record behind it.

export const PROOF_KINDS = [
  { key: "review", label: "Customer review" },
  { key: "press", label: "News mention" },
  { key: "customer", label: "Customer logo" },
  { key: "certificate", label: "Certificate" },
] as const;
export type ProofKind = (typeof PROOF_KINDS)[number]["key"];

export interface Proof { slug: string; kind: ProofKind; title: string; text: string; source: string; link?: string; image?: string; rating?: number }

const safeUrl = (value: unknown) => typeof value === "string" && /^https:\/\//i.test(value) ? value : undefined;

export function readProof(rows: unknown): Proof[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const { slug, title, excerpt, body, data } = row as Record<string, unknown>;
    const extra = data && typeof data === "object" ? data as Record<string, unknown> : {};
    const kind = PROOF_KINDS.find((item) => item.key === extra.kind)?.key;
    if (typeof slug !== "string" || typeof title !== "string" || !title.trim() || !kind) return [];
    const text = [body, excerpt].find((value): value is string => typeof value === "string" && value.trim() !== "") ?? "";
    if (kind === "review" && !text) return [];
    const rating = Number(extra.rating);
    return [{ slug, kind, title: title.trim(), text: text.trim(), source: typeof extra.source === "string" ? extra.source.trim() : "", link: safeUrl(extra.link), image: safeUrl(extra.image), rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : undefined }];
  });
}
