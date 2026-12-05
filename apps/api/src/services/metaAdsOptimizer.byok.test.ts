import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ capability: vi.fn(), run: vi.fn(), connection: vi.fn(), stamp: vi.fn(), wallet: vi.fn(), debit: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: { metaAdsConnection: { findUnique: m.connection, update: m.stamp } } }));
vi.mock("./customerTextAi.service", () => ({ customerTextAiCapability: m.capability, runCustomerTextAiJson: m.run }));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: () => "local-fixture-meta-token", encryptToken: () => "encrypted-fixture" }));
vi.mock("./billing.service", () => ({ assertCanAffordAi: m.wallet, debitAi: m.debit }));
import { runMetaCampaignOptimizer } from "./metaAds.service";
const finding = { campaignId: "ad-a", campaignName: "Invented name", severity: "low", issue: "Test a variation", suggestion: "Review one creative", reasoning: "Use the saved data" };
beforeEach(() => {
  vi.clearAllMocks(); m.capability.mockResolvedValue({ available: true }); m.connection.mockResolvedValue({ tenantId: "tenant-a", adAccountId: "123", accessToken: "encrypted-fixture" }); m.stamp.mockResolvedValue(undefined); m.run.mockResolvedValue({ summary: "Review a creative", findings: [finding, { ...finding, campaignId: "foreign-ad" }] });
  vi.stubGlobal("fetch", vi.fn(async (raw: string) => new Response(JSON.stringify({ data: raw.includes("/campaigns?") ? [{ id: "ad-a", name: "Actual connected campaign", status: "PAUSED", effective_status: "PAUSED", objective: "ENGAGEMENT" }] : [{ campaign_id: "ad-a", impressions: "500", clicks: "10", spend: "20", reach: "450" }] }), { status: 200 })));
});
afterEach(() => vi.unstubAllGlobals());
describe("actual Meta optimizer uses only customer Ads optimizer AI", () => {
  it("checks own AI opt-in before any Meta reads or AI invocation", async () => {
    m.capability.mockResolvedValue({ available: false });
    await expect(runMetaCampaignOptimizer({ tenantId: "tenant-a" })).rejects.toMatchObject({ statusCode: 400 });
    expect(m.capability).toHaveBeenCalledExactlyOnceWith("tenant-a", "ADS_OPTIMIZER"); expect(fetch).not.toHaveBeenCalled(); expect(m.run).not.toHaveBeenCalled();
  });
  it("passes bounded validation and own scope to BYOK, never debits a wallet or mutates ads", async () => {
    const result = await runMetaCampaignOptimizer({ tenantId: "tenant-a", userId: "owner-a", datePreset: "last_7d" });
    expect(m.run).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tenantId: "tenant-a", userId: "owner-a", module: "ADS_OPTIMIZER", feature: "meta_ads_optimizer_byok", schema: expect.any(Object) }));
    const schema = m.run.mock.calls[0][0].schema;
    expect(schema.safeParse({ summary: "A review", findings: [finding] }).success).toBe(true);
    expect(schema.safeParse({ summary: "A review", findings: [{ ...finding, severity: "invented" }] }).success).toBe(false);
    expect(schema.safeParse({ summary: "", findings: [] }).success).toBe(false);
    expect(result.findings).toEqual([{ ...finding, campaignName: "Actual connected campaign" }]);
    expect(result.analyzedCampaignCount).toBe(1); expect(m.wallet).not.toHaveBeenCalled(); expect(m.debit).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.every(([, options]) => (options as RequestInit).method === "GET")).toBe(true);
    expect(m.connection).toHaveBeenCalledWith({ where: { tenantId: "tenant-a" } });
  });
});
