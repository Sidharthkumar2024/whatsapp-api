import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({ refresh: vi.fn(), owners: vi.fn() }));
vi.mock("./productAccess.service", () => ({ assertProductEnabled: vi.fn(async () => undefined) }));
vi.mock("./socialYouTubeOAuth.service", () => ({ refreshYouTubeCommentCredentials: provider.refresh, youtubeOAuthEnabled: async () => false }));
vi.mock("./socialYouTubeComments", () => ({ verifyYouTubeVideoOwners: provider.owners }));
import { dispatchSocialComment } from "./socialCommentRuntime.service";
import { socialCommentAccountFingerprint, YOUTUBE_COMMENT_SCOPE } from "./socialCommentCore";
import * as audit from "./audit.service";
import { saveSocialCommentSettings, saveSocialCommentRule, handoffSocialComment, deleteSocialCommentData } from "./socialCommentAutomation.service";

describe.skipIf(process.env.NEXAFLOW_SOCIAL_COMMENT_DB_TEST !== "1")("Social comment automation on fresh disposable PostgreSQL", () => {
  const marker = `social-comment-fixture-${randomUUID()}`;
  let tenantId = "", userId = "", accountId = "";
  const actor = () => ({ tenantId, userId });
  const settings = (expectedRevision = 0, dailyCap = 10) => ({ enabled: false, consent: false, allOwnVideos: true, videoIds: [], dailyCap, expectedRevision });
  const rule = (expectedRevision = 0, replyText = "Fixture public reply") => ({ name: "Price enquiry", enabled: true, matchType: "CONTAINS" as const, keywords: ["price"], replyText, priority: 10, expectedRevision });

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_social_comment_[a-z0-9_]+$/.test(url.pathname))
      throw new Error("A fresh dedicated nexaflow_social_comment_* database on explicit-port local PostgreSQL is required; preview and shared databases are forbidden.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (override && new URL(override).href !== url.href)
      throw new Error("Social comment database read/pooled overrides must match the same disposable database.");
    const existing = await Promise.all([prisma.tenant.count(), prisma.user.count(), prisma.socialAccount.count(), prisma.socialCommentSettings.count(), prisma.socialCommentRule.count(), prisma.socialCommentReceipt.count()]);
    if (existing.some(count => count !== 0)) throw new Error("Social comment integration tests require a fresh empty database, not an existing fixture or preview.");
    const tenant = await prisma.tenant.create({ data: { name: marker, type: "DIRECT", status: "ACTIVE" } }); tenantId = tenant.id;
    const user = await prisma.user.create({ data: { tenantId, email: `${marker}@example.invalid`, name: "Fixture owner", password: "synthetic_hash_not_a_real_password", role: "BUSINESS_ADMIN", status: "ACTIVE" } }); userId = user.id;
    const account = await prisma.socialAccount.create({ data: { tenantId, platform: "YOUTUBE", handle: marker, externalId: `UC${"a".repeat(22)}`, status: "CONNECTED" } }); accountId = account.id;
  }, 30_000);
  beforeEach(async () => {
    vi.clearAllMocks(); vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "true");
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Live provider calls are forbidden in disposable database tests."); }));
    provider.refresh.mockRejectedValue(new Error("Unexpected provider refresh")); provider.owners.mockRejectedValue(new Error("Unexpected provider ownership lookup"));
    await prisma.socialCommentReceipt.deleteMany({ where: { tenantId } });
    await prisma.socialCommentRule.deleteMany({ where: { tenantId } });
    await prisma.socialCommentSettings.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({ where: { tenantId } });
  });
  afterEach(() => {
    expect(provider.refresh).not.toHaveBeenCalled(); expect(provider.owners).not.toHaveBeenCalled(); expect(globalThis.fetch).not.toHaveBeenCalled();
    vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals();
  });
  afterAll(async () => {
    if (tenantId) {
      await prisma.socialCommentReceipt.deleteMany({ where: { tenantId } }); await prisma.socialCommentRule.deleteMany({ where: { tenantId } }); await prisma.socialCommentSettings.deleteMany({ where: { tenantId } });
      await prisma.socialAccount.deleteMany({ where: { tenantId, id: accountId } }); await prisma.auditLog.deleteMany({ where: { tenantId } });
      await prisma.user.deleteMany({ where: { tenantId, id: userId } }); await prisma.tenant.deleteMany({ where: { id: tenantId, name: marker } });
    }
    await prisma.$disconnect();
  });
  async function receipt(settingsId: string, ruleId: string, status: "READY" | "UNKNOWN" = "READY") {
    return prisma.socialCommentReceipt.create({ data: { tenantId, settingsId, accountId, channelId: `UC${"a".repeat(22)}`, videoId: "video000001", threadId: randomUUID(), commentId: randomUUID(), publishedAt: new Date(), commentText: "price?", commentHash: "a".repeat(64), ruleId, ruleRevision: 1, settingsRevision: 0, replyText: "Fixture public reply", status, expiresAt: new Date(Date.now() + 86400000) } });
  }
  const auditCount = () => prisma.auditLog.count({ where: { tenantId, resource: "SocialCommentAutomation" } });

  it("consumes the first revision zero once across concurrent real transactions", async () => {
    const results = await Promise.allSettled([saveSocialCommentSettings(actor(), accountId, settings(0, 11)), saveSocialCommentSettings(actor(), accountId, settings(0, 12))]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(result => result.status === "rejected"); expect(rejected).toMatchObject({ reason: { statusCode: 409 } });
    expect(await prisma.socialCommentSettings.count({ where: { tenantId, accountId } })).toBe(1);
    const row = await prisma.socialCommentSettings.findUniqueOrThrow({ where: { tenantId_accountId: { tenantId, accountId } } });
    expect(row.policyRevision).toBe(1); expect([11, 12]).toContain(row.dailyCap); expect(row.enabled).toBe(false); expect(await auditCount()).toBe(1);
  });
  it("rejects a sequential stale settings save without changing committed data or audit", async () => {
    await saveSocialCommentSettings(actor(), accountId, settings(0, 14));
    await expect(saveSocialCommentSettings(actor(), accountId, settings(0, 29))).rejects.toMatchObject({ statusCode: 409 });
    expect(await prisma.socialCommentSettings.findUniqueOrThrow({ where: { tenantId_accountId: { tenantId, accountId } } })).toMatchObject({ policyRevision: 1, dailyCap: 14, enabled: false });
    expect(await auditCount()).toBe(1);
  });
  it("rolls initial rule/settings creation and later changes back on a real audit FK failure", async () => {
    // The actor and Prisma calls stay real. Only this audit fixture substitutes
    // a nonexistent actor, so PostgreSQL itself must reject the transaction.
    const actualLogAudit = audit.logAudit;
    const injectMissingAuditActor = () => vi.spyOn(audit, "logAudit").mockImplementation((input, transaction) => {
      expect(transaction).toBeDefined();
      return actualLogAudit({ ...input, userId: "nonexistent_social_comment_audit_canary" }, transaction);
    });
    let spy = injectMissingAuditActor();
    await expect(saveSocialCommentRule(actor(), accountId, null, rule())).rejects.toMatchObject({ code: "P2003" }); spy.mockRestore();
    expect(await prisma.socialCommentSettings.count({ where: { tenantId } })).toBe(0); expect(await prisma.socialCommentRule.count({ where: { tenantId } })).toBe(0); expect(await auditCount()).toBe(0);
    const created = await saveSocialCommentRule(actor(), accountId, null, rule());
    const saved = await prisma.socialCommentSettings.findUniqueOrThrow({ where: { tenantId_accountId: { tenantId, accountId } } });
    const pending = await receipt(saved.id, created.id);
    spy = injectMissingAuditActor();
    await expect(saveSocialCommentSettings(actor(), accountId, settings(0, 21))).rejects.toMatchObject({ code: "P2003" });
    await expect(saveSocialCommentRule(actor(), accountId, created.id, rule(1, "Must not commit"))).rejects.toMatchObject({ code: "P2003" }); spy.mockRestore();
    expect(await prisma.socialCommentSettings.findUniqueOrThrow({ where: { id: saved.id } })).toMatchObject({ policyRevision: 0, dailyCap: 10 });
    expect(await prisma.socialCommentRule.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ revision: 1, replyText: "Fixture public reply" });
    expect(await prisma.socialCommentReceipt.findUniqueOrThrow({ where: { id: pending.id } })).toMatchObject({ status: "READY", reason: null }); expect(await auditCount()).toBe(1);
  });
  it("creates and edits a real rule by revision, hands off pending receipts and deletes local data without a send", async () => {
    const created = await saveSocialCommentRule(actor(), accountId, null, rule());
    const saved = await prisma.socialCommentSettings.findUniqueOrThrow({ where: { tenantId_accountId: { tenantId, accountId } } });
    const pending = await receipt(saved.id, created.id);
    await saveSocialCommentRule(actor(), accountId, created.id, rule(1, "Reviewed revised reply"));
    expect(await prisma.socialCommentRule.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ revision: 2, replyText: "Reviewed revised reply" });
    expect(await prisma.socialCommentReceipt.findUniqueOrThrow({ where: { id: pending.id } })).toMatchObject({ status: "HANDOFF", reason: "RULE_CHANGED" });
    await expect(saveSocialCommentRule(actor(), accountId, created.id, rule(1, "Stale reply"))).rejects.toMatchObject({ statusCode: 409 });
    const uncertain = await receipt(saved.id, created.id, "UNKNOWN"); await handoffSocialComment(actor(), uncertain.id);
    expect(await prisma.socialCommentReceipt.findUniqueOrThrow({ where: { id: uncertain.id } })).toMatchObject({ status: "HANDOFF", reason: "HANDLED_WITHOUT_RESEND", providerReplyId: null });
    await expect(handoffSocialComment(actor(), uncertain.id)).rejects.toMatchObject({ statusCode: 409 });
    await deleteSocialCommentData(actor(), accountId);
    expect(await prisma.socialCommentSettings.count({ where: { tenantId } })).toBe(0); expect(await prisma.socialCommentRule.count({ where: { tenantId } })).toBe(0); expect(await prisma.socialCommentReceipt.count({ where: { tenantId } })).toBe(0);
    expect(await auditCount()).toBe(4); expect(await prisma.message.count({ where: { conversation: { tenantId } } })).toBe(0);
  });
  it("a queued public reply hands off without provider work after its platform Owner is downgraded", async () => {
    await prisma.user.update({ where: { id: userId }, data: { role: "SUPER_ADMIN", platformRole: "OWNER" } });
    try {
      const created = await saveSocialCommentRule(actor(), accountId, null, rule());
      const saved = await prisma.socialCommentSettings.findUniqueOrThrow({ where: { tenantId_accountId: { tenantId, accountId } } });
      const account = await prisma.socialAccount.update({ where: { id: accountId }, data: { oauthRefreshToken: "encrypted-fixture-only", oauthGrantedScopes: [YOUTUBE_COMMENT_SCOPE], oauthAuthorizedUserId: userId, oauthGrantedAt: new Date() } });
      await prisma.socialCommentSettings.update({ where: { id: saved.id }, data: { enabled: true, enabledAt: new Date(Date.now() - 60000), consentAt: new Date(), enabledByUserId: userId, accountFingerprint: socialCommentAccountFingerprint(account) } });
      const pending = await receipt(saved.id, created.id);
      await prisma.user.update({ where: { id: userId }, data: { platformRole: "FINANCE" } });
      await dispatchSocialComment(tenantId, pending.id);
      expect(await prisma.socialCommentReceipt.findUniqueOrThrow({ where: { id: pending.id } })).toMatchObject({ status: "HANDOFF", reason: "ACCESS_OR_POLICY_CHANGED" });
      expect(provider.refresh).not.toHaveBeenCalled(); expect(provider.owners).not.toHaveBeenCalled(); expect(globalThis.fetch).not.toHaveBeenCalled();
    } finally { await prisma.user.update({ where: { id: userId }, data: { role: "BUSINESS_ADMIN", platformRole: null } }); }
  });

});
