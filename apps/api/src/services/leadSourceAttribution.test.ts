import { describe, expect, it } from "vitest";
import {
  classifyLead,
  computeAttribution,
  type AttributionLeadRow,
} from "./leadSourceAttribution";

describe("classifyLead", () => {
  it("classifies won / lost / open", () => {
    expect(classifyLead("CLOSED_WON")).toBe("won");
    expect(classifyLead("CLOSED_LOST")).toBe("lost");
    expect(classifyLead("NEGOTIATION_FAILED")).toBe("lost");
    expect(classifyLead("NEW")).toBe("open");
    expect(classifyLead("QUALIFIED")).toBe("open");
    expect(classifyLead("PROPOSAL_SENT")).toBe("open");
  });

  it("treats an unknown status as open (never silently won)", () => {
    expect(classifyLead("SOMETHING_ELSE")).toBe("open");
  });
});

describe("computeAttribution", () => {
  it("aggregates leads per source with conversion rate", () => {
    const rows: AttributionLeadRow[] = [
      { source: "META_ADS", status: "CLOSED_WON" },
      { source: "META_ADS", status: "CLOSED_WON" },
      { source: "META_ADS", status: "CLOSED_LOST" },
      { source: "META_ADS", status: "NEW" },
      { source: "WEBSITE", status: "CLOSED_WON" },
      { source: "WEBSITE", status: "NEW" },
    ];
    const out = computeAttribution(rows);

    const meta = out.find((r) => r.source === "META_ADS")!;
    expect(meta).toMatchObject({ leads: 4, won: 2, lost: 1, open: 1, conversionRate: 0.5 });

    const web = out.find((r) => r.source === "WEBSITE")!;
    expect(web).toMatchObject({ leads: 2, won: 1, lost: 0, open: 1, conversionRate: 0.5 });
  });

  it("folds a null source into UNKNOWN", () => {
    const out = computeAttribution([{ source: null, status: "NEW" }]);
    expect(out).toEqual([
      { source: "UNKNOWN", leads: 1, won: 0, lost: 0, open: 1, conversionRate: 0 },
    ]);
  });

  it("rounds conversionRate to 4 decimals", () => {
    // 1 won of 3 → 0.3333…
    const out = computeAttribution([
      { source: "X", status: "CLOSED_WON" },
      { source: "X", status: "NEW" },
      { source: "X", status: "NEW" },
    ]);
    expect(out[0].conversionRate).toBe(0.3333);
  });

  it("sorts by wins desc, then leads desc, then source name", () => {
    const out = computeAttribution([
      { source: "LOW", status: "NEW" },
      { source: "LOW", status: "NEW" },
      { source: "HIGH", status: "CLOSED_WON" },
      { source: "MID", status: "CLOSED_WON" },
    ]);
    // HIGH and MID both have 1 win (tie) → fewer-leads tie broken by name (HIGH<MID);
    // LOW has 0 wins → last despite more leads.
    expect(out.map((r) => r.source)).toEqual(["HIGH", "MID", "LOW"]);
  });

  it("returns an empty array for no leads", () => {
    expect(computeAttribution([])).toEqual([]);
  });
});
