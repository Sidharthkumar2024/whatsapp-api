import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ actor: vi.fn(), accounts: vi.fn(), account: vi.fn(), settings: vi.fn(), receipts: vi.fn(), oauth: vi.fn(), refresh: vi.fn(), inspect: vi.fn(), transaction: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { socialAccount: { findMany: m.accounts, findFirst: m.account }, youTubeLiveChatSettings: { findMany: m.settings }, youTubeLiveChatReceipt: { findMany: m.receipts }, $transaction: m.transaction } }));
vi.mock("./socialCommentActor.service", () => ({ assertSocialCommentActor: m.actor }));
vi.mock("./socialYouTubeOAuth.service", () => ({ refreshYouTubeLiveChatCredentials: m.refresh, youtubeOAuthEnabled: m.oauth }));
vi.mock("./youtubeLiveChatTransport", () => ({ inspectYouTubeLiveVideo: m.inspect }));
vi.mock("./audit.service", () => ({ logAudit: vi.fn() }));
import { saveYouTubeLiveSettings, youtubeLiveOverview } from "./youtubeLiveChat.service";
const actor = { tenantId: "tenant", userId: "owner" };
const account = { id: "owned", tenantId: "tenant", platform: "YOUTUBE", handle: "Our channel", externalId: `UC${"a".repeat(22)}`, status: "CONNECTED", oauthRefreshToken: "encrypted", oauthGrantedScopes: ["https://www.googleapis.com/auth/youtube.force-ssl"], oauthAuthorizedUserId: "owner", oauthGrantedAt: new Date() };
beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("YOUTUBE_LIVE_CHAT_ENABLED", "true"); m.actor.mockResolvedValue({ role: "BUSINESS_ADMIN", platformRole: null }); m.accounts.mockResolvedValue([account]); m.settings.mockResolvedValue([]); m.receipts.mockResolvedValue([]); m.oauth.mockResolvedValue(true); m.account.mockResolvedValue(account); });
afterEach(() => vi.unstubAllEnvs());
it("uses the final verified platform actor for all effect capabilities after independent reads", async () => {
  m.actor.mockResolvedValueOnce({ role: "SUPER_ADMIN", platformRole: "OWNER" }).mockResolvedValueOnce({ role: "SUPER_ADMIN", platformRole: "AUDITOR" });
  const result = await youtubeLiveOverview(actor);
  expect(result.canManage).toBe(false); expect(result.accounts[0]).toMatchObject({ available: false, canAuthorize: false, reason: "ROLE_READ_ONLY" });
  expect(m.refresh).not.toHaveBeenCalled(); expect(m.inspect).not.toHaveBeenCalled();
});
it("keeps saved account details while installation-disabled effects remain unavailable", async () => {
  vi.stubEnv("YOUTUBE_LIVE_CHAT_ENABLED", "false"); const result = await youtubeLiveOverview(actor);
  expect(result.accounts[0]).toMatchObject({ id: "owned", available: false, canAuthorize: false, reason: "INSTALLATION_DISABLED" });
  expect(JSON.stringify(result)).not.toContain("encrypted"); expect(m.refresh).not.toHaveBeenCalled();
});
it("rejects a foreign account before credential refresh, provider verification or transaction", async () => {
  m.account.mockResolvedValueOnce(null);
  await expect(saveYouTubeLiveSettings(actor, "foreign", { videoId: "video000001", enabled: true, consent: true, rules: [], dailyCap: 20, expectedRevision: 0 })).rejects.toMatchObject({ statusCode: 404 });
  expect(m.account).toHaveBeenCalledWith({ where: { id: "foreign", tenantId: "tenant", platform: "YOUTUBE" } });
  expect(m.refresh).not.toHaveBeenCalled(); expect(m.inspect).not.toHaveBeenCalled(); expect(m.transaction).not.toHaveBeenCalled();
});
it("cannot enable without exact saved grants and explicit approved-rule consent", async () => {
  await expect(saveYouTubeLiveSettings(actor, "owned", { videoId: "video000001", enabled: true, consent: false, rules: [], dailyCap: 20, expectedRevision: 0 })).rejects.toMatchObject({ statusCode: 403 });
  expect(m.refresh).not.toHaveBeenCalled(); expect(m.transaction).not.toHaveBeenCalled();
});
