import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ connection: vi.fn(), decrypt: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: { metaAdsConnection: { findUnique: mocks.connection } } }));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: mocks.decrypt, encryptToken: vi.fn() }));
import { searchMetaTargeting } from "./metaAds.service";
const respond = (data: unknown, status = 200, headers?: Record<string, string>) => new Response(JSON.stringify(data), { status, headers });
const interest = (id: number, name = `Sports ${id}`) => ({ id: String(id), name, path: ["Interests", "Sports"] });
beforeEach(() => { vi.clearAllMocks(); mocks.connection.mockResolvedValue({ tenantId: "workspace-a", accessToken: "encrypted-only", adAccountId: "123456" }); mocks.decrypt.mockReturnValue("private-meta-token"); });
afterEach(() => vi.unstubAllGlobals());

describe("tenant Meta targeting search", () => {
  it("uses only the connected tenant token in an auth header and returns normalized interests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond({ data: [interest(1), interest(1), { id: "2", name: "  Fitness  ", audience_size: 9999 }] })); vi.stubGlobal("fetch", fetchMock);
    expect(await searchMetaTargeting({ tenantId: "workspace-a", kind: "INTEREST", q: " Sports " })).toEqual({ accountId: "123456", truncated: false, choices: [{ id: "1", name: "Sports 1", kind: "INTEREST", category: "Interests / Sports" }, { id: "2", name: "Fitness", kind: "INTEREST" }] });
    expect(mocks.connection).toHaveBeenCalledExactlyOnceWith({ where: { tenantId: "workspace-a" } });
    expect(mocks.decrypt).toHaveBeenCalledExactlyOnceWith("encrypted-only");
    const [url, options] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.origin).toBe("https://graph.facebook.com"); expect(url.pathname).toMatch(/^\/v[^/]+\/search$/);
    expect(Object.fromEntries(url.searchParams)).toEqual({ type: "adinterest", limit: "100", q: "Sports" });
    expect(url.href).not.toContain("private-meta-token");
    expect(options).toMatchObject({ method: "GET", redirect: "error", headers: { Authorization: "Bearer private-meta-token" } });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });

  it("maps country/city/region keys and supplied country codes without invented ids", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond({ data: [
      { key: "IN", name: "India", type: "country" }, { key: "228", name: "Delhi", type: "city", country_code: "in" }, { key: 229, name: "Delhi region", type: "region", country_code: "IN" },
      { name: "No key" }, { id: Number.MAX_SAFE_INTEGER + 1, name: "Unsafe numeric key" }, { key: "230", name: "" },
    ] })); vi.stubGlobal("fetch", fetchMock);
    const result = await searchMetaTargeting({ tenantId: "workspace-a", kind: "LOCATION", q: "India" });
    expect(result.choices).toEqual([
      { id: "IN", name: "India", kind: "LOCATION", countryCode: "IN", category: "country" },
      { id: "228", name: "Delhi", kind: "LOCATION", countryCode: "IN", category: "city" },
      { id: "229", name: "Delhi region", kind: "LOCATION", countryCode: "IN", category: "region" },
    ]);
    const url = fetchMock.mock.calls[0][0] as URL;
    expect(url.searchParams.get("type")).toBe("adgeolocation"); expect(JSON.parse(url.searchParams.get("location_types")!)).toEqual(["city", "region", "country"]);
  });

  it("filters demographics by name/category locally without sending the ignored q parameter", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond({ data: [
      { id: "1", name: "Newly engaged", type: "life_events" }, { id: "2", name: "Parents", path: ["Demographics", "Life events"] }, { id: "3", name: "College graduate", path: ["Education"] },
    ] })); vi.stubGlobal("fetch", fetchMock);
    expect((await searchMetaTargeting({ tenantId: "workspace-a", kind: "DEMOGRAPHIC", q: "LIFE" })).choices.map(item => item.id)).toEqual(["1", "2"]);
    expect(Object.fromEntries((fetchMock.mock.calls[0][0] as URL).searchParams)).toEqual({ type: "adTargetingCategory", limit: "100", class: "demographics" });
  });

  it("uses bounded cursor pages on the fixed Graph endpoint and signals incomplete demographic results", async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: URL) => respond({ data: [{ id: String(fetchMock.mock.calls.length), name: "Education" }], paging: { cursors: { after: `cursor-${fetchMock.mock.calls.length}` }, next: "https://untrusted.invalid/?access_token=never-follow" } })); vi.stubGlobal("fetch", fetchMock);
    expect(await searchMetaTargeting({ tenantId: "workspace-a", kind: "DEMOGRAPHIC", q: "Parents" })).toEqual({ accountId: "123456", choices: [], truncated: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const urls = fetchMock.mock.calls.map(call => call[0] as URL);
    expect(urls.every(url => url.origin === "https://graph.facebook.com" && url.pathname.endsWith("/search"))).toBe(true);
    expect(urls.map(url => url.searchParams.get("after"))).toEqual([null, "cursor-1", "cursor-2"]);
    const signals = fetchMock.mock.calls.map(call => (call[1] as RequestInit).signal); expect(new Set(signals).size).toBe(1);
  });

  it("caps choices at25 and does not fetch another page once full", async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond({ data: Array.from({ length: 80 }, (_, i) => interest(i)), paging: { cursors: { after: "next" }, next: "https://graph.facebook.com/next" } })); vi.stubGlobal("fetch", fetchMock);
    const result = await searchMetaTargeting({ tenantId: "workspace-a", kind: "INTEREST", q: "Sports" });
    expect(result.choices).toHaveLength(25); expect(result.truncated).toBe(true); expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops repeated cursors and distinguishes valid empty responses from unavailable provider results", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => respond({ data: [], paging: { cursors: { after: "repeated" }, next: "https://graph.facebook.com/next" } })); vi.stubGlobal("fetch", fetchMock);
    expect((await searchMetaTargeting({ tenantId: "workspace-a", kind: "DEMOGRAPHIC", q: "Parents" })).truncated).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValueOnce(respond({ data: [] }));
    expect(await searchMetaTargeting({ tenantId: "workspace-a", kind: "INTEREST", q: "Unknown term" })).toEqual({ choices: [], accountId: "123456", truncated: false });
  });

  it.each([401, 403, 429, 500])("masks upstream HTTP%s error content instead of returning a fake empty result", async status => {
    const fetchMock = vi.fn().mockResolvedValue(respond({ error: { message: "private-meta-token sensitive account detail" } }, status)); vi.stubGlobal("fetch", fetchMock);
    let caught: unknown;
    try { await searchMetaTargeting({ tenantId: "workspace-a", kind: "INTEREST", q: "Sports" }); } catch (error) { caught = error; }
    expect(caught).toMatchObject({ statusCode: status === 401 || status === 403 ? 401 : 502 });
    expect(String(caught)).not.toContain("private-meta-token"); expect(String(caught)).not.toContain("sensitive account detail"); expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed/oversized provider data and transport errors with masked errors", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(respond({ data: {} })).mockResolvedValueOnce(respond({ data: [] }, 200, { "Content-Length": String(513 * 1024) })).mockRejectedValueOnce(new Error("private-meta-token transport detail")); vi.stubGlobal("fetch", fetchMock);
    for (let i = 0; i < 3; i++) await expect(searchMetaTargeting({ tenantId: "workspace-a", kind: "INTEREST", q: "Sports" })).rejects.toThrow("could not be verified");
  });

  it("requires a tenant connection and validates search without using supplied credentials or remote calls", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(searchMetaTargeting({ tenantId: "workspace-a", kind: "INTEREST", q: "x" })).rejects.toMatchObject({ statusCode: 400 });
    mocks.connection.mockResolvedValue(null);
    await expect(searchMetaTargeting({ tenantId: "workspace-a", kind: "LOCATION", q: "Delhi" })).rejects.toMatchObject({ statusCode: 404 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
