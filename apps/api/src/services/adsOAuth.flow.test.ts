import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], kv: new Map<string, string>(), save: vi.fn(), user: vi.fn(), fetch: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ AdsOAuthProvider: { META_ADS: "META_ADS", GOOGLE_ADS: "GOOGLE_ADS" }, Prisma: {}, prisma: {
  user: { findFirst: m.user },
  adsOAuthState: {
    create: async ({ data }: { data: Record<string, unknown> }) => { m.rows.push({ id: String(m.rows.length), consumedAt: null, ...data }); return m.rows.at(-1); },
    findUnique: async ({ where }: { where: { stateHash: string } }) => m.rows.find(row => row.stateHash === where.stateHash) ?? null,
    updateMany: async ({ where }: { where: { id: string } }) => { const row = m.rows.find(item => item.id === where.id && !item.consumedAt); if (row) row.consumedAt = new Date(); return { count: row ? 1 : 0 }; },
    deleteMany: async () => ({ count: 0 }),
  },
} }));
vi.mock("../lib/redis", () => ({ getRedis: async () => ({ get: async (key: string) => m.kv.get(key) ?? null, set: async (key: string, value: string) => { m.kv.set(key, value); }, del: async (key: string) => { m.kv.delete(key); } }) }));
vi.mock("./platformSettings.service", () => ({ getApiUrl: async () => "https://api.example.test", getWebUrl: async () => "https://portal.example.test",
  getMetaAppCredentials: async () => ({ appId: "123456", appSecret: "app-secret" }), getGoogleAdsCredentials: async () => null }));
vi.mock("./metaAds.service", () => ({ saveMetaAdsConnection: m.save }));
vi.mock("./googleAds.service", () => ({ saveGoogleAdsConnection: vi.fn() }));
import { chooseMetaAdAccount, completeMetaAdsOAuth, getMetaAdAccountChoices, startMetaAdsOAuth } from "./adsOAuth.service";

const who = { tenantId: "tenant-a", userId: "owner" };
let accounts: { account_id: string; name: string }[];
beforeEach(() => {
  m.rows.length = 0; m.kv.clear(); m.save.mockReset().mockImplementation(async (input: { adAccountId: string }) => ({ id: "connection", adAccountId: input.adAccountId }));
  m.user.mockReset().mockResolvedValue({ role: "BUSINESS_ADMIN", customRole: null });
  accounts = [{ account_id: "11", name: "Shop" }, { account_id: "22", name: "Studio" }];
  vi.stubGlobal("fetch", m.fetch.mockReset().mockImplementation(async (input: URL | string) => String(input).includes("/adaccounts")
    ? Response.json({ data: accounts }) : Response.json({ access_token: "meta-secret-token", expires_in: 5_000_000 })));
});
async function signIn() {
  const started = await startMetaAdsOAuth(who);
  return completeMetaAdsOAuth({ state: started.state, browserNonce: started.browserNonce, code: "code" });
}

describe("Meta Ads sign-in without typing an account ID", () => {
  it("saves the only ad account straight away", async () => {
    accounts = [accounts[0]];
    await expect(signIn()).resolves.toMatchObject({ outcome: "success", connectionId: "connection" });
    expect(m.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tenantId: "tenant-a", adAccountId: "11", authMethod: "OAUTH" }));
  });
  it("offers several accounts only to the person who signed in", async () => {
    await expect(signIn()).resolves.toMatchObject({ outcome: "choose", connectionId: null });
    expect(m.save).not.toHaveBeenCalled(); expect([...m.kv.values()].join()).not.toContain("meta-secret-token");
    expect(await getMetaAdAccountChoices("tenant-a", "owner")).toHaveLength(2);
    expect(await getMetaAdAccountChoices("tenant-b", "owner")).toEqual([]);
    await expect(chooseMetaAdAccount("tenant-b", "owner", "22")).rejects.toMatchObject({ statusCode: 409 });
    await expect(chooseMetaAdAccount("tenant-a", "owner", "99")).rejects.toMatchObject({ statusCode: 400 });
    await expect(chooseMetaAdAccount("tenant-a", "owner", "22")).resolves.toMatchObject({ adAccountId: "22" });
    expect(await getMetaAdAccountChoices("tenant-a", "owner")).toEqual([]);
  });
  it("says so when Meta has no ad account", async () => { accounts = []; await expect(signIn()).resolves.toMatchObject({ outcome: "no-accounts" }); });
  it("refuses a sign-in finished in another browser or by someone who lost access", async () => {
    const started = await startMetaAdsOAuth(who);
    await expect(completeMetaAdsOAuth({ state: started.state, browserNonce: "", code: "code" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(completeMetaAdsOAuth({ state: started.state, browserNonce: "other", code: "code" })).rejects.toMatchObject({ statusCode: 400 });
    expect(m.fetch).not.toHaveBeenCalled();
    m.user.mockResolvedValue({ role: "AGENT", customRole: null });
    await expect(signIn()).rejects.toMatchObject({ statusCode: 403 }); expect(m.save).not.toHaveBeenCalled();
  });
});
