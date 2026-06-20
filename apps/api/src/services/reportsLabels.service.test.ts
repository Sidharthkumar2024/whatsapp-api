import { describe, expect, it } from "vitest";
import { tallyLabels } from "./reportsLabels.service";

describe("tallyLabels", () => {
  it("counts labels across conversations", () => {
    const out = tallyLabels([
      { labels: ["urgent", "vip"] },
      { labels: ["urgent"] },
      { labels: [] },
    ]);
    expect(out).toEqual([
      { label: "urgent", conversations: 2 },
      { label: "vip", conversations: 1 },
    ]);
  });

  it("sorts by count desc then label asc, and trims/ignores blanks", () => {
    const out = tallyLabels([
      { labels: ["b", " a ", ""] },
      { labels: ["a"] },
      { labels: ["b"] },
    ]);
    // a:2, b:2 -> tie broken alphabetically; blank ignored
    expect(out).toEqual([
      { label: "a", conversations: 2 },
      { label: "b", conversations: 2 },
    ]);
  });

  it("handles no rows", () => {
    expect(tallyLabels([])).toEqual([]);
  });
});
