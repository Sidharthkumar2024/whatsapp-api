import { prisma } from "@nexaflow/db";

// =====================================================================
// Reports → Labels. Conversation labels are a free-form String[] (no label
// registry), so we tally them in-process: select just the labels of the
// window's conversations and count per label. tallyLabels is pure + tested.
// =====================================================================

export interface LabelCount {
  label: string;
  conversations: number;
}

/** Pure: flatten + count labels across rows, sorted by count desc then name. */
export function tallyLabels(rows: { labels: string[] }[]): LabelCount[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const raw of row.labels ?? []) {
      const label = (raw ?? "").trim();
      if (!label) continue;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([label, conversations]) => ({ label, conversations }))
    .sort((a, b) => b.conversations - a.conversations || a.label.localeCompare(b.label));
}

export async function getLabelsReport(tenantId: string, since: Date): Promise<LabelCount[]> {
  const rows = await prisma.conversation.findMany({
    where: { tenantId, createdAt: { gte: since } },
    select: { labels: true },
  });
  return tallyLabels(rows);
}
