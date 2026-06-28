// =====================================================================
// Meta cursor-pagination helper (dependency-free so it's trivially testable).
// Meta's /leads endpoint returns one page at a time with a cursors.after token;
// the lead-sync worker must follow it or leads beyond the first page are lost.
// =====================================================================

export interface PagedResponse<T> {
  data?: T[];
  paging?: { cursors?: { after?: string } };
}

/**
 * Follow Meta cursor pagination, accumulating every row across pages. Stops at
 * `maxPages` (a safety cap), when there's no `after` cursor, or on an empty page.
 */
export async function accumulateLeads<T>(
  fetchPage: (after?: string) => Promise<PagedResponse<T>>,
  maxPages = 20,
): Promise<T[]> {
  const all: T[] = [];
  let after: string | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const res = await fetchPage(after);
    const rows = res.data ?? [];
    all.push(...rows);
    after = res.paging?.cursors?.after;
    if (!after || rows.length === 0) break;
  }
  return all;
}
