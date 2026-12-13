import { Prisma, type Plan } from "@nexaflow/db";
import { describe, expect, it, vi } from "vitest";
import { applyCustomerAnnualReprice, inspectCustomerAnnualReprice } from "./customerAnnualReprice.service";
import { CUSTOMER_ANNUAL_PRICE_REVISION } from "./customerCatalogRevision";

const references = { subscriptions: 4, planCheckouts: 7, partnerRetailPrices: 2, partnerRetailCheckouts: 3 };
const epoch = new Date("2026-12-12T00:00:00Z");
type Row = Plan & { _count: typeof references };

function plans(): Row[] {
  const common = {
    description: "A configured description", billingCycle: "annual", messageQuota: 1_000_000,
    aiCreditsPerMonth: 0, chatbotEnabled: true, adsIntegrationEnabled: false, creativeStudioEnabled: false,
    apiAccessEnabled: true, partnerLevel: "FULL", entitlements: null, createdAt: epoch, updatedAt: epoch,
    _count: { ...references },
  };
  return [
    { ...common, id: "free", name: "STARTER", displayName: "Free Forever", priceInPaisa: 0, billingCycle: "monthly", contactLimit: 100, agentLimit: 1, campaignLimit: 1, connectedNumberLimit: 1 },
    { ...common, id: "solo-old", name: "SOLO", displayName: "Solo", priceInPaisa: 399_900, contactLimit: 1_000, agentLimit: 1, campaignLimit: 10, connectedNumberLimit: 1 },
    { ...common, id: "growth-old", name: "GROWTH", displayName: "Growth", priceInPaisa: 599_900, contactLimit: 5_000, agentLimit: 3, campaignLimit: 25, connectedNumberLimit: 5, apiAccessEnabled: false },
    { ...common, id: "pro-old", name: "PRO", displayName: "Pro", priceInPaisa: 749_900, contactLimit: 20_000, agentLimit: 8, campaignLimit: 100, connectedNumberLimit: 10 },
  ];
}

function fixture(input = plans()) {
  const rows = structuredClone(input);
  const tx = {
    $executeRaw: vi.fn(), $queryRaw: vi.fn(),
    plan: {
      findMany: vi.fn(async () => structuredClone(rows)),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, entitlements: data.entitlements === Prisma.DbNull ? null : data.entitlements,
          createdAt: epoch, updatedAt: epoch, _count: { subscriptions: 0, planCheckouts: 0, partnerRetailPrices: 0, partnerRetailCheckouts: 0 } } as unknown as Row;
        rows.push(row); return { id: row.id };
      }),
      update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(),
    },
    subscription: { update: vi.fn(), updateMany: vi.fn() },
    customerPlanCheckout: { update: vi.fn() }, invoice: { update: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  const db = tx as unknown as Prisma.TransactionClient;
  return { tx, db, rows };
}

describe("additive annual customer repricing", () => {
  it("dry-runs exact source rows, prices and retained references without writing", async () => {
    const f = fixture(); const before = JSON.stringify(f.rows);
    const proposal = await inspectCustomerAnnualReprice(f.db);
    expect(proposal.status).toBe("ready");
    expect(proposal.changes.map(row => [row.source.id, row.source.priceInPaisa, row.proposed.priceInPaisa])).toEqual([
      ["solo-old", 399_900, 499_900], ["growth-old", 599_900, 699_900], ["pro-old", 749_900, 849_900],
    ]);
    expect(proposal.changes.every(row => row.sourceReferences.subscriptions === 4)).toBe(true);
    expect(proposal.proposalSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(f.rows)).toBe(before);
    expect(f.tx.plan.create).not.toHaveBeenCalled(); expect(f.tx.auditLog.create).not.toHaveBeenCalled();
  });

  it("keeps all limits, flags, descriptions and opaque entitlement data in the new immutable rows", async () => {
    const input = plans(); input[1].entitlements = { retainedFixture: ["WHATSAPP", "shopify"] };
    input[1].agentLimit = 2;
    const f = fixture(input); const old = JSON.stringify(f.rows);
    const proposal = await inspectCustomerAnnualReprice(f.db);
    await expect(applyCustomerAnnualReprice(f.db, "owner", proposal.proposalSha256)).resolves.toMatchObject({ status: "published", createdPlanIds: expect.any(Array) });
    expect(JSON.stringify(f.rows.slice(0, 4))).toBe(old);
    expect(f.rows.find(row => row.id === CUSTOMER_ANNUAL_PRICE_REVISION.SOLO.id)).toMatchObject({
      priceInPaisa: 499_900, agentLimit: 2, connectedNumberLimit: 1,
      entitlements: input[1].entitlements, adsIntegrationEnabled: false, description: input[1].description,
    });
    expect(f.tx.plan.create).toHaveBeenCalledTimes(3); expect(f.tx.auditLog.create).toHaveBeenCalledTimes(3);
    for (const forbidden of [f.tx.plan.update, f.tx.plan.updateMany, f.tx.plan.deleteMany, f.tx.subscription.update,
      f.tx.subscription.updateMany, f.tx.customerPlanCheckout.update, f.tx.invoice.update]) expect(forbidden).not.toHaveBeenCalled();
    const audit = f.tx.auditLog.create.mock.calls[0][0].data;
    expect(JSON.parse(audit.oldValues).preservedSource.id).toBe("solo-old");
    expect(JSON.parse(audit.newValues).proposalSha256).toBe(proposal.proposalSha256);
  });

  it("idempotently recognizes the completed revision even if replayed with the original proposal hash", async () => {
    const f = fixture(); const proposal = await inspectCustomerAnnualReprice(f.db);
    await applyCustomerAnnualReprice(f.db, "owner", proposal.proposalSha256);
    await expect(applyCustomerAnnualReprice(f.db, "owner", proposal.proposalSha256)).resolves.toMatchObject({ status: "already_published", createdPlanIds: [] });
    expect(f.tx.plan.create).toHaveBeenCalledTimes(3); expect(f.tx.auditLog.create).toHaveBeenCalledTimes(3);
  });

  it("refuses a stale row proposal before any new catalog or audit record", async () => {
    const f = fixture(); const proposal = await inspectCustomerAnnualReprice(f.db);
    f.rows[1].contactLimit += 1;
    await expect(applyCustomerAnnualReprice(f.db, "owner", proposal.proposalSha256)).rejects.toThrow("proposal changed");
    expect(f.tx.plan.create).not.toHaveBeenCalled(); expect(f.tx.auditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    { priceInPaisa: 390_000 }, { billingCycle: "monthly" }, { displayName: "Custom Solo" }, { connectedNumberLimit: 2 },
  ])("rejects unapproved source terms (%j)", async changed => {
    const input = plans(); Object.assign(input[1], changed); const f = fixture(input);
    await expect(inspectCustomerAnnualReprice(f.db)).rejects.toThrow(/unrecognized catalog terms|ambiguous source rows/);
    expect(f.tx.plan.create).not.toHaveBeenCalled();
  });

  it("clones only annual rows while preserving a separate configured monthly offer", async () => {
    const input = plans(); const monthly = { ...input[1], id: "solo-monthly", billingCycle: "monthly", priceInPaisa: 50_000 };
    const f = fixture([...input, monthly]); const proposal = await inspectCustomerAnnualReprice(f.db);
    expect(proposal.changes[0].source.id).toBe("solo-old");
    await applyCustomerAnnualReprice(f.db, "owner", proposal.proposalSha256);
    expect(f.rows.find(row => row.id === monthly.id)).toEqual(monthly);
  });

  it("refuses ambiguous source rows and incomplete reserved revisions", async () => {
    const input = plans();
    await expect(inspectCustomerAnnualReprice(fixture([...input, { ...input[1], id: "other-solo" }]).db)).rejects.toThrow("ambiguous");
    await expect(inspectCustomerAnnualReprice(fixture([...input, { ...input[1], id: CUSTOMER_ANNUAL_PRICE_REVISION.SOLO.id }]).db)).rejects.toThrow("incomplete");
  });

  it("does not overwrite an already-published revision that was later customized", async () => {
    const f = fixture(); const proposal = await inspectCustomerAnnualReprice(f.db);
    await applyCustomerAnnualReprice(f.db, "owner", proposal.proposalSha256);
    f.rows.find(row => row.id === CUSTOMER_ANNUAL_PRICE_REVISION.PRO.id)!.priceInPaisa -= 1;
    await expect(applyCustomerAnnualReprice(f.db, "owner", proposal.proposalSha256)).rejects.toThrow("different terms");
    expect(f.tx.plan.create).toHaveBeenCalledTimes(3);
  });

  it("leaves a fresh catalog already on the requested prices untouched", async () => {
    const input = plans(); for (const row of input) if (row.name !== "STARTER") row.priceInPaisa = CUSTOMER_ANNUAL_PRICE_REVISION[row.name as keyof typeof CUSTOMER_ANNUAL_PRICE_REVISION].priceInPaisa;
    const f = fixture(input); const proposal = await inspectCustomerAnnualReprice(f.db);
    expect(proposal.status).toBe("already_current");
    await applyCustomerAnnualReprice(f.db, "owner", proposal.proposalSha256);
    expect(f.tx.plan.create).not.toHaveBeenCalled(); expect(f.tx.auditLog.create).not.toHaveBeenCalled();
  });
});
