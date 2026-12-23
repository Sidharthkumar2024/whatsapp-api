import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ connection: vi.fn(), decrypt: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: { metaAdsConnection: { findUnique: mocks.connection } } }));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: mocks.decrypt, encryptToken: vi.fn() }));
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { getAccountDailyInsights } from "./metaAds.service";
const row = (date = "2026-12-03", values: Record<string, unknown> = {}) => ({ date_start: date, date_stop: date, spend: "12.50", clicks: "3", impressions: "150", ...values });
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
beforeEach(() => { vi.clearAllMocks(); mocks.connection.mockResolvedValue({ accessToken: "encrypted-fixture", adAccountId: "123456" }); mocks.decrypt.mockReturnValue("private-meta-fixture"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("account daily Meta insights", () => {
  it("reads only the tenant connection and requested account/day fields with nullable normalized metrics", async () => {
    const remote = vi.fn().mockResolvedValue(respond({ data: [row("2026-12-03"), row("2026-12-02", { spend: undefined, clicks: "0", impressions: "bad", access_token: "must-not-return" })] })); vi.stubGlobal("fetch", remote);
    const result = await getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "last_7d" });
    expect(mocks.connection).toHaveBeenCalledTimes(2); expect(mocks.connection).toHaveBeenNthCalledWith(1, { where: { tenantId: "workspace-a" } }); expect(mocks.connection).toHaveBeenNthCalledWith(2, { where: { tenantId: "workspace-a" }, select: { adAccountId: true, accessToken: true } }); expect(mocks.decrypt).toHaveBeenCalledExactlyOnceWith("encrypted-fixture");
    expect(result).toEqual({ accountId: "123456", datePreset: "last_7d", truncated: false, rows: [
      { dateStart: "2026-12-02", dateStop: "2026-12-02", spend: null, clicks: 0, impressions: null }, { dateStart: "2026-12-03", dateStop: "2026-12-03", spend: 12.5, clicks: 3, impressions: 150 },
    ] });
    expect(JSON.stringify(result)).not.toContain("must-not-return"); expect(JSON.stringify(result)).not.toContain("private-meta-fixture");
    const url = new URL(remote.mock.calls[0][0]); expect(url.origin).toBe(new URL(META_GRAPH_BASE).origin); expect(url.pathname).toMatch(/^\/v[^/]+\/act_123456\/insights$/);
    expect(Object.fromEntries(url.searchParams)).toEqual({ fields: "date_start,date_stop,spend,clicks,impressions", level: "account", time_increment: "1", date_preset: "last_7d", limit: "100", access_token: "private-meta-fixture" });
    expect(remote.mock.calls[0][1]).toMatchObject({ method: "GET", signal: expect.any(AbortSignal) });
  });

  it("uses cursor pages on the fixed account edge and never follows a supplied next URL", async () => {
    const remote = vi.fn().mockResolvedValueOnce(respond({ data: [row("2026-12-02")], paging: { next: "https://foreign.invalid/steal?access_token=never", cursors: { after: "page-two" } } })).mockResolvedValueOnce(respond({ data: [row("2026-12-03"), row("2026-12-02")] })); vi.stubGlobal("fetch", remote);
    const result = await getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "this_month" }); expect(result.rows).toHaveLength(2); expect(result.truncated).toBe(false);
    const urls = remote.mock.calls.map(call => new URL(call[0])); expect(urls.map(url => url.searchParams.get("after"))).toEqual([null, "page-two"]); expect(urls.every(url => url.origin === new URL(META_GRAPH_BASE).origin && url.pathname.endsWith("/act_123456/insights"))).toBe(true);
  });

  it("bounds pagination at three pages and reports incomplete data", async () => {
    const remote = vi.fn().mockImplementation(async () => respond({ data: [row(`2026-12-0${remote.mock.calls.length}`)], paging: { next: "https://foreign.invalid", cursors: { after: `cursor-${remote.mock.calls.length}` } } })); vi.stubGlobal("fetch", remote);
    const result = await getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "last_28d" }); expect(remote).toHaveBeenCalledTimes(3); expect(result.rows).toHaveLength(3); expect(result.truncated).toBe(true);
  });

  it.each([undefined, "repeat", "x".repeat(2049)])("stops unusable or repeated cursors (%s)", async cursor => {
    const remote = vi.fn().mockImplementation(async () => respond({ data: [row()], paging: { next: "https://foreign.invalid", cursors: { after: cursor } } })); vi.stubGlobal("fetch", remote);
    expect((await getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "today" })).truncated).toBe(true); expect(remote).toHaveBeenCalledTimes(cursor === "repeat" ? 2 : 1);
  });

  it("caps oversized daily pages at one hundred unique rows and reports truncation", async () => {
    const remote = vi.fn().mockResolvedValue(respond({ data: Array.from({ length: 101 }, (_, index) => row(new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10))), paging: { next: "https://foreign.invalid", cursors: { after: "more" } } })); vi.stubGlobal("fetch", remote);
    const result = await getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "this_month" }); expect(result.rows).toHaveLength(100); expect(result.truncated).toBe(true); expect(remote).toHaveBeenCalledTimes(1);
  });

  it("distinguishes valid empty data and unavailable metrics without inventing calendar rows", async () => {
    const remote = vi.fn().mockResolvedValueOnce(respond({ data: [] })).mockResolvedValueOnce(respond({ data: [row("2026-12-01", { spend: "", clicks: "-1", impressions: "1.5" }), row("2026-12-03", { spend: "Infinity", clicks: null, impressions: "9007199254740992" })] })); vi.stubGlobal("fetch", remote);
    expect((await getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "yesterday" })).rows).toEqual([]);
    const result = await getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "last_7d" }); expect(result.rows.map(row => row.dateStart)).toEqual(["2026-12-01", "2026-12-03"]); expect(result.rows.every(row => row.spend === null && row.clicks === null && row.impressions === null)).toBe(true);
  });

  it.each([{ data: {} }, { data: [row("2026-02-31")] }, { data: [row("2026-12-03", { date_stop: "2026-12-04" })] }, { data: [row(), row("2026-12-03", { spend: "99" })] }, { error: { message: "private-meta-fixture" } }])("rejects malformed or conflicting provider data rather than showing an empty report", async body => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(body))); await expect(getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "today" })).rejects.toMatchObject({ statusCode: 502, message: expect.stringContaining("could not be verified") });
  });

  it("masks provider and transport errors while retaining explicit authorization failure", async () => {
    const remote = vi.fn().mockResolvedValueOnce(respond({ error: { message: "private-meta-fixture" } }, 403)).mockRejectedValueOnce(new Error("private-meta-fixture")); vi.stubGlobal("fetch", remote);
    await expect(getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "today" })).rejects.toMatchObject({ statusCode: 401, message: "Meta daily insights were not authorized. Reconnect the ad account and review its permissions." });
    await expect(getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "today" })).rejects.toMatchObject({ statusCode: 502, message: "Meta daily insights could not be verified. Try again or check the connected ad account." });
  });

  it.each([null, { adAccountId: "987654", accessToken: "encrypted-fixture" }, { adAccountId: "123456", accessToken: "rotated-private-token" }])("rejects a deleted, changed-account or rotated-token connection after all provider pages (%s)", async current => {
    const remote = vi.fn().mockImplementation(async () => {
      if (remote.mock.calls.length === 1) return respond({ data: [row("2026-12-02")], paging: { next: "https://foreign.invalid", cursors: { after: "final-page" } } });
      mocks.connection.mockResolvedValueOnce(current); return respond({ data: [row("2026-12-03")] });
    }); vi.stubGlobal("fetch", remote);
    const attempt = getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "last_7d" });
    await expect(attempt).rejects.toMatchObject({ statusCode: 409, message: "The saved Meta ad account changed while daily insights were loading. Reopen Meta Ads and load the report again." });
    expect(mocks.connection).toHaveBeenLastCalledWith({ where: { tenantId: "workspace-a" }, select: { adAccountId: true, accessToken: true } }); expect(remote).toHaveBeenCalledTimes(2);
    const error = await attempt.catch(error => error); expect(String(error)).not.toContain("rotated-private-token"); expect(String(error)).not.toContain("private-meta-fixture"); expect(error).not.toHaveProperty("rows");
  });

  it("rejects missing connections, invalid account paths and unsupported dates without provider calls", async () => {
    const remote = vi.fn(); vi.stubGlobal("fetch", remote); mocks.connection.mockResolvedValueOnce(null);
    await expect(getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "today" })).rejects.toMatchObject({ statusCode: 404 });
    mocks.connection.mockResolvedValueOnce({ adAccountId: "123/other", accessToken: "encrypted-fixture" }); await expect(getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "today" })).rejects.toMatchObject({ statusCode: 502 });
    await expect(getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "maximum" as "today" })).rejects.toMatchObject({ statusCode: 400 }); expect(remote).not.toHaveBeenCalled();
  });

  it.each([undefined, "v26.0"])("aligns the shared Graph default and honors explicit META_GRAPH_VERSION (%s)", async version => {
    vi.stubEnv("META_GRAPH_VERSION", version); vi.resetModules(); const service = await import("./metaAds.service"); const remote = vi.fn().mockResolvedValue(respond({ data: [] })); vi.stubGlobal("fetch", remote);
    await service.getAccountDailyInsights({ tenantId: "workspace-a", datePreset: "today" }); expect(new URL(remote.mock.calls[0][0]).origin + new URL(remote.mock.calls[0][0]).pathname).toBe(version ? `https://graph.facebook.com/${version}/act_123456/insights` : `${META_GRAPH_BASE}/act_123456/insights`); vi.resetModules();
  });
});
