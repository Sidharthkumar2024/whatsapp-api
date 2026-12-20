import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SEAT_REVISION, CUSTOMER_ANNUAL_PRICE_REVISION, selectCurrentCustomerCatalogPlans } from "./customerCatalogRevision";

const legacy = [
  { id: "free", name: "STARTER", billingCycle: "monthly", priceInPaisa: 0 },
  { id: "solo-old", name: "SOLO", billingCycle: "annual", priceInPaisa: 399_900 },
  { id: "growth-old", name: "GROWTH", billingCycle: "annual", priceInPaisa: 599_900 },
  { id: "pro-old", name: "PRO", billingCycle: "annual", priceInPaisa: 749_900 },
  { id: "custom", name: "CUSTOM", billingCycle: "monthly", priceInPaisa: 0 },
];
const revision = Object.entries(CUSTOMER_ANNUAL_PRICE_REVISION).map(([name, terms]) => ({ ...terms, name, billingCycle: "annual" }));

describe("current direct customer catalog", () => {
  it("preserves existing catalogs before atomic publication", () => {
    expect(selectCurrentCustomerCatalogPlans(legacy)).toBe(legacy);
  });

  it("selects only revised paid offers and retains Free/custom rows without changing historical objects", () => {
    const input = [...legacy, ...revision];
    const before = JSON.stringify(input);
    expect(selectCurrentCustomerCatalogPlans(input).map(plan => plan.id)).toEqual(["free", "custom", ...revision.map(plan => plan.id)]);
    expect(JSON.stringify(input)).toBe(before);
    expect(legacy[1].priceInPaisa).toBe(399_900);
  });

  it("preserves configured monthly offers when only annual terms are revised", () => {
    const monthly = { ...legacy[1], id: "solo-monthly", billingCycle: "monthly", priceInPaisa: 50_000 };
    expect(selectCurrentCustomerCatalogPlans([...legacy, monthly, ...revision])).toContain(monthly);
  });

  it("refuses an incomplete revision instead of exposing old-price offers", () => {
    expect(() => selectCurrentCustomerCatalogPlans([...legacy, revision[0]])).toThrow("incomplete");
    expect(() => selectCurrentCustomerCatalogPlans([...legacy, ...revision.slice(0, 2)])).toThrow("incomplete");
  });

  it.each(["CUSTOM", "STARTER"])("rejects a reserved ID belonging to %s", name => {
    expect(() => selectCurrentCustomerCatalogPlans([...legacy, { ...revision[0], name }, ...revision.slice(1)])).toThrow("administrator review");
  });

  it("requires annual revision rows and allows future authorized price edits to remain visible", () => {
    expect(() => selectCurrentCustomerCatalogPlans([...legacy, { ...revision[0], billingCycle: "monthly" }, ...revision.slice(1)])).toThrow("administrator review");
    expect(selectCurrentCustomerCatalogPlans([...legacy, { ...revision[0], priceInPaisa: 550_000 }, ...revision.slice(1)]).find(plan => plan.name === "SOLO")?.priceInPaisa).toBe(550_000);
  });

  it("uses distinct IDs accepted by existing planId cuid validators", () => {
    const ids = revision.map(plan => plan.id);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(z.string().cuid().safeParse(id).success).toBe(true);
  });
});

it("only offers the current pair while preserving the original Pro subscription row", () => {
  const six = { ...revision[2], id: SEAT_REVISION.PRO, agentLimit: 6 };
  const twelve = { ...six, name: "PRO_PLUS", id: SEAT_REVISION.PRO_PLUS, agentLimit: 12, priceInPaisa: 1_500_000 };
  const plans = [...legacy, ...revision, six, twelve];
  expect(selectCurrentCustomerCatalogPlans(plans).filter(plan => plan.name.startsWith("PRO"))).toEqual([six, twelve]);
  expect(plans).toContain(revision[2]);
  expect(() => selectCurrentCustomerCatalogPlans([...revision, six])).toThrow(/Incomplete seat/);
  expect(() => selectCurrentCustomerCatalogPlans([...revision, six, { ...twelve, name: "PRO" }])).toThrow(/Incomplete seat/);
});
