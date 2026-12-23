import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { YOUTUBE_COMMENT_SCOPE } from "./socialCommentCore";
const m = vi.hoisted(() => ({ accountsList: vi.fn(), settingsList: vi.fn(), rulesList: vi.fn(), receiptsList: vi.fn(), actor: vi.fn(), account: vi.fn(), settings: vi.fn(), upsert: vi.fn(), lock: vi.fn(), rules: vi.fn(), count: vi.fn(), create: vi.fn(), updateRule: vi.fn(), updateSettings: vi.fn(), receipts: vi.fn(), deleteReceipts: vi.fn(), deleteRules: vi.fn(), deleteSettings: vi.fn(), audit: vi.fn(), transaction: vi.fn(), refresh: vi.fn(), owners: vi.fn() }));
const tx = { socialAccount: { findFirst: m.account }, socialCommentSettings: { findUnique: m.settings, upsert: m.upsert, updateMany: m.updateSettings, deleteMany: m.deleteSettings }, socialCommentRule: { findFirst: m.rules, count: m.count, create: m.create, updateMany: m.updateRule, deleteMany: m.deleteRules }, socialCommentReceipt: { updateMany: m.receipts, deleteMany: m.deleteReceipts }, $queryRaw: m.lock, $executeRaw: vi.fn(), auditLog: { create: m.audit } };
vi.mock("@nexaflow/db", () => ({ prisma: { socialAccount: { findFirst: m.account, findMany: m.accountsList }, socialCommentSettings: { findMany: m.settingsList }, socialCommentRule: { findMany: m.rulesList }, socialCommentReceipt: { findMany: m.receiptsList }, $transaction: m.transaction } }));
vi.mock("./socialCommentActor.service", () => ({ assertSocialCommentActor: m.actor }));
vi.mock("./socialYouTubeOAuth.service", () => ({ refreshYouTubeCommentCredentials: m.refresh, youtubeOAuthEnabled: async () => true }));
vi.mock("./socialYouTubeComments", () => ({ verifyYouTubeVideoOwners: m.owners }));
import { deleteSocialCommentData, handoffSocialComment, saveSocialCommentRule, saveSocialCommentSettings, socialCommentOverview } from "./socialCommentAutomation.service";
const actor = { tenantId: "tenant-a", userId: "owner" }, channel = `UC${"a".repeat(22)}`;
const account = { id: "account", tenantId: actor.tenantId, platform: "YOUTUBE", status: "CONNECTED", externalId: channel, oauthRefreshToken: "encrypted", oauthGrantedScopes: [YOUTUBE_COMMENT_SCOPE], oauthAuthorizedUserId: "grant-owner", oauthGrantedAt: new Date(0) };
const settings = { id: "settings", tenantId: actor.tenantId, accountId: account.id, channelId: channel, policyRevision: 1, enabledByUserId: null, consentAt: null, accountFingerprint: null };
const input = { enabled: true, consent: true, allOwnVideos: true, videoIds: [], dailyCap: 10, expectedRevision: 1 };
const ruleInput = { name: "Price", enabled: false, matchType: "CONTAINS" as const, keywords: ["price"], replyText: "Reply", priority: 0, expectedRevision: 0 };
beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "true");
  m.transaction.mockImplementation(fn => fn(tx)); m.account.mockResolvedValue({ ...account }); m.settings.mockResolvedValue({ ...settings }); m.upsert.mockResolvedValue({ ...settings });
  m.actor.mockResolvedValue(undefined); m.updateSettings.mockResolvedValue({ count: 1 }); m.updateRule.mockResolvedValue({ count: 1 }); m.receipts.mockResolvedValue({ count: 1 });
  m.rules.mockResolvedValue({ id: "rule" }); m.count.mockResolvedValue(0); m.create.mockResolvedValue({ id: "rule" }); m.refresh.mockResolvedValue({ token: "t" }); m.owners.mockResolvedValue(new Set(["video000001"]));
});
afterEach(() => vi.unstubAllEnvs());
describe("comment policy writes and transactional audit", () => {
  it("uses explicit own grant, consent, active actors and fresh non-retro boundary", async () => {
    await saveSocialCommentSettings(actor, account.id, input, { ipAddress: "127.0.0.1" });
    expect(m.actor).toHaveBeenCalledWith({ tenantId: actor.tenantId, userId: "grant-owner" });
    expect(m.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "settings", tenantId: actor.tenantId, policyRevision: 1 }, data: expect.objectContaining({ enabled: true, enabledAt: expect.any(Date), enabledByUserId: actor.userId, consentAt: expect.any(Date), pollPageToken: null }) }));
    expect(m.audit).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: actor.tenantId, userId: actor.userId, newValues: JSON.stringify({ operation: "SAVE_SETTINGS" }), ipAddress: "127.0.0.1" }) });
  });
  it.each(["flag", "consent", "scope", "video", "revision", "rules", "fingerprint"])("cannot enable with missing/changed %s", async mode => {
    let body = { ...input };
    if (mode === "flag") vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "false");
    if (mode === "consent") body.consent = false;
    if (mode === "scope") m.account.mockResolvedValue({ ...account, oauthGrantedScopes: [] });
    if (mode === "video") { body = { ...body, allOwnVideos: false, videoIds: ["video000001"] } as typeof body; m.owners.mockResolvedValue(new Set()); }
    if (mode === "revision") body.expectedRevision = 0;
    if (mode === "rules") m.rules.mockResolvedValue(null);
    if (mode === "fingerprint") m.account.mockResolvedValueOnce(account).mockResolvedValueOnce({ ...account, oauthRefreshToken: "rotated" });
    await expect(saveSocialCommentSettings(actor, account.id, body)).rejects.toBeDefined(); expect(m.updateSettings).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
  });
  it("checks owned account scope and denies LinkedIn settings/rules", async () => {
    m.account.mockResolvedValue(null); await expect(saveSocialCommentSettings(actor, "foreign", input)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.account).toHaveBeenCalledWith({ where: { tenantId: actor.tenantId, id: "foreign", platform: { in: ["YOUTUBE", "LINKEDIN"] } } });
    m.account.mockResolvedValue({ ...account, platform: "LINKEDIN" }); await expect(saveSocialCommentRule(actor, account.id, null, ruleInput)).rejects.toMatchObject({ statusCode: 403 });
  });
  it("propagates audit failure inside settings transaction so the caller cannot commit enablement", async () => {
    m.audit.mockRejectedValue(new Error("audit unavailable")); await expect(saveSocialCommentSettings(actor, account.id, input)).rejects.toThrow("audit unavailable");
    expect(m.transaction).toHaveBeenCalledOnce(); expect(m.audit).toHaveBeenCalledOnce();
  });
  it("compares a concurrent first save against the locked revision, not the pre-upsert absence", async () => {
    // Both requests originally had an absent policy (expected 0). The first
    // commits while the second is waiting for the settings lock/upsert.
    m.upsert.mockResolvedValue({ ...settings, policyRevision: 0 });
    m.settings.mockResolvedValue({ ...settings, policyRevision: 1 });
    await expect(saveSocialCommentSettings(actor, account.id, { ...input, expectedRevision: 0 })).rejects.toMatchObject({ statusCode: 409 });
    expect(m.lock.mock.invocationCallOrder[0]).toBeLessThan(m.settings.mock.invocationCallOrder[0]);
    expect(m.updateSettings).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
  });
  it("consumes an initialized zero revision exactly once", async () => {
    m.upsert.mockResolvedValue({ ...settings, policyRevision: 0 }); m.settings.mockResolvedValue({ ...settings, policyRevision: 0 });
    await saveSocialCommentSettings(actor, account.id, { ...input, expectedRevision: 0 });
    expect(m.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ policyRevision: 0 }) }));
    expect(m.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ policyRevision: 0 }), data: expect.objectContaining({ policyRevision: { increment: 1 } }) }));
    m.upsert.mockResolvedValue({ ...settings, policyRevision: 1 }); m.settings.mockResolvedValue({ ...settings, policyRevision: 1 });
    await expect(saveSocialCommentSettings(actor, account.id, { ...input, expectedRevision: 0 })).rejects.toMatchObject({ statusCode: 409 }); expect(m.updateSettings).toHaveBeenCalledTimes(1);
  });
  it.each(["rule", "handoff", "delete"])("makes %s audit part of the same transaction", async operation => {
    m.audit.mockRejectedValue(new Error("audit unavailable"));
    const call = operation === "rule" ? saveSocialCommentRule(actor, account.id, null, ruleInput) : operation === "handoff" ? handoffSocialComment(actor, "receipt") : deleteSocialCommentData(actor, account.id);
    await expect(call).rejects.toThrow("audit unavailable"); expect(m.transaction).toHaveBeenCalledOnce();
    expect(JSON.stringify(m.audit.mock.calls)).not.toContain("encrypted"); expect(JSON.stringify(m.audit.mock.calls)).not.toContain("Reply");
  });
  it("hands off without any transition back to READY", async () => {
    await handoffSocialComment(actor, "receipt"); expect(m.receipts).toHaveBeenCalledWith({ where: { id: "receipt", tenantId: actor.tenantId, status: { in: ["READY", "FAILED", "SKIPPED", "UNKNOWN"] } }, data: { status: "HANDOFF", reason: "HANDLED_WITHOUT_RESEND", claimToken: null } });
  });
  it("deletes only tenant-scoped data after disabling settings, in FK-safe order", async () => {
    await deleteSocialCommentData(actor, account.id); expect(m.updateSettings.mock.invocationCallOrder[0]).toBeLessThan(m.deleteReceipts.mock.invocationCallOrder[0]);
    expect(m.deleteReceipts).toHaveBeenCalledWith({ where: { tenantId: actor.tenantId, settingsId: "settings" } });
    expect(m.deleteReceipts.mock.invocationCallOrder[0]).toBeLessThan(m.deleteRules.mock.invocationCallOrder[0]); expect(m.deleteRules.mock.invocationCallOrder[0]).toBeLessThan(m.deleteSettings.mock.invocationCallOrder[0]);
  });
});

it("platform read-only overview keeps redacted accounts but never advertises effect/authorization capability", async () => {
  m.accountsList.mockResolvedValue([account]); m.settingsList.mockResolvedValue([]); m.rulesList.mockResolvedValue([]); m.receiptsList.mockResolvedValue([]); m.actor.mockResolvedValue({ role: "SUPER_ADMIN", platformRole: "FINANCE" });
  const data = await socialCommentOverview(actor); expect(data).toMatchObject({ canManage: false, featureEnabled: true, accounts: [{ id: "account", available: false, canAuthorize: false, reason: "PLATFORM_ROLE_READ_ONLY" }] }); expect(JSON.stringify(data)).not.toContain("encrypted"); expect(m.refresh).not.toHaveBeenCalled(); expect(m.actor).toHaveBeenCalledWith(actor, expect.anything(), true, false);
});
it("overview derives capability from the final actor after a role downgrade during its reads", async () => {
  m.accountsList.mockResolvedValue([account]); m.settingsList.mockResolvedValue([]); m.rulesList.mockResolvedValue([]); m.receiptsList.mockResolvedValue([]);
  m.actor.mockResolvedValueOnce({ role: "SUPER_ADMIN", platformRole: "OWNER" }).mockResolvedValueOnce({ role: "SUPER_ADMIN", platformRole: "SUPPORT" });
  expect((await socialCommentOverview(actor)).canManage).toBe(false);
});
