import { describe, expect, it, vi } from "vitest";
import { accumulateLeads, type PagedResponse } from "./metaLeadPaging";

describe("accumulateLeads", () => {
  it("follows the after cursor across pages", async () => {
    const pages: Record<string, PagedResponse<number>> = {
      "": { data: [1, 2], paging: { cursors: { after: "c1" } } },
      c1: { data: [3, 4], paging: { cursors: { after: "c2" } } },
      c2: { data: [5] }, // no cursor → stop
    };
    const fetchPage = vi.fn(async (after?: string) => pages[after ?? ""]);
    expect(await accumulateLeads(fetchPage)).toEqual([1, 2, 3, 4, 5]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it("returns a single page's data when there's no cursor", async () => {
    const fetchPage = vi.fn(async () => ({ data: [1, 2, 3] }));
    expect(await accumulateLeads(fetchPage)).toEqual([1, 2, 3]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("stops on an empty page even if a cursor is present", async () => {
    const fetchPage = vi.fn(async () => ({ data: [], paging: { cursors: { after: "x" } } }));
    expect(await accumulateLeads(fetchPage)).toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("honors the maxPages safety cap", async () => {
    // Every page yields a cursor → would loop forever without the cap.
    const fetchPage = vi.fn(async () => ({ data: [1], paging: { cursors: { after: "loop" } } }));
    const out = await accumulateLeads(fetchPage, 3);
    expect(out).toEqual([1, 1, 1]);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });
});
