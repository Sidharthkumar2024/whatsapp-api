import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const provider = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock("./socialDispatch", () => ({ dispatchOne: provider.dispatch }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: vi.fn(async () => undefined) }));
import { clonePost, createPost, getPost, updatePost } from "./social.service";
import { publishPostNow } from "./socialPublish.service";

describe.skipIf(process.env.NEXAFLOW_SOCIAL_EDITING_DB_TEST !== "1")("Social editing and cloning on isolated PostgreSQL", () => {
  const marker = `social-editing-${randomUUID()}`;
  let tenantId: string;
  let foreignId: string;
  let accountId: string;
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_(?:calling_test_wa|social_editing_[a-z\d_]+|commerce_social_publish_\d+)$/.test(url.pathname)) throw new Error("An isolated Social Editing database is required.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (override && new URL(override).href !== url.href) throw new Error("All database overrides must use the same isolated target.");
    const own = await prisma.tenant.create({ data: { name: marker } }); tenantId = own.id;
    const foreign = await prisma.tenant.create({ data: { name: marker } }); foreignId = foreign.id;
    const account = await prisma.socialAccount.create({ data: { tenantId, platform: "FACEBOOK", handle: marker, externalId: "123", accessToken: "fixture-token-never-sent", status: "CONNECTED" } }); accountId = account.id;
  });
  beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Real provider calls are forbidden."); })); });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(async () => {
    if (tenantId) { await prisma.socialPost.deleteMany({ where: { tenantId: { in: [tenantId, foreignId] } } }); await prisma.socialAccount.deleteMany({ where: { tenantId } }); await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, foreignId] }, name: marker } }); }
    await prisma.$disconnect();
  });
  const draft = () => createPost(tenantId, { caption: "Saved original", targetAccountIds: [accountId] });

  it("saves, reloads, reschedules and unschedules the same draft with explicit revisions", async () => {
    const post = await draft();
    const opened = await getPost(tenantId, post.id);
    await updatePost(tenantId, post.id, { caption: "Edited complete text", scheduledAt: "2099-12-25T10:30:00.000Z", expectedUpdatedAt: opened.updatedAt });
    const scheduled = await getPost(tenantId, post.id);
    expect(scheduled).toMatchObject({ caption: "Edited complete text", status: "SCHEDULED", scheduledAt: "2099-12-25T10:30:00.000Z" });
    await updatePost(tenantId, post.id, { scheduledAt: null, expectedUpdatedAt: scheduled.updatedAt });
    expect(await getPost(tenantId, post.id)).toMatchObject({ status: "DRAFT", scheduledAt: null });
    expect(provider.dispatch).not.toHaveBeenCalled();
  });

  it("concurrent edits choose one revision winner rather than overwriting each other", async () => {
    const post = await draft(); const opened = await getPost(tenantId, post.id);
    const results = await Promise.allSettled([updatePost(tenantId, post.id, { caption: "Edit A", expectedUpdatedAt: opened.updatedAt }), updatePost(tenantId, post.id, { caption: "Edit B", expectedUpdatedAt: opened.updatedAt })]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find(result => result.status === "rejected")).toMatchObject({ reason: { statusCode: 409 } });
  });

  it("clones an attempted post as a clean draft and refuses to mutate its receipt history", async () => {
    const post = await draft();
    await prisma.socialPost.update({ where: { id: post.id, tenantId }, data: { status: "FAILED", results: [{ accountId, ok: false, outcomeUncertain: true }] } });
    const copy = await clonePost(tenantId, post.id);
    expect(copy).toMatchObject({ status: "DRAFT", scheduledAt: null, editable: true, publishingUncertain: false });
    expect((await prisma.socialPost.findUniqueOrThrow({ where: { id: copy.id, tenantId } })).results).toBe(null);
    await expect(updatePost(tenantId, post.id, { caption: "Changed attempt" })).rejects.toMatchObject({ statusCode: 409 });
    expect(provider.dispatch).not.toHaveBeenCalled();
  });

  it("does not expose foreign detail or clone a foreign post/account", async () => {
    const post = await draft();
    await expect(getPost(foreignId, post.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(clonePost(foreignId, post.id)).rejects.toMatchObject({ statusCode: 404 });
    const foreign = await prisma.socialAccount.create({ data: { tenantId: foreignId, platform: "FACEBOOK", handle: marker + "foreign" } });
    try {
      await prisma.socialPost.update({ where: { id: post.id, tenantId }, data: { targetAccountIds: [accountId, foreign.id] } });
      const copy = await clonePost(tenantId, post.id);
      expect(copy.targetAccountIds).toEqual([accountId]);
      expect(JSON.stringify(await getPost(tenantId, post.id))).not.toContain("fixture-token-never-sent");
    } finally { await prisma.socialAccount.deleteMany({ where: { id: foreign.id, tenantId: foreignId } }); }
  });

  it("a claimed publisher prevents the open editor from changing the post", async () => {
    const post = await draft(); const opened = await getPost(tenantId, post.id);
    let release!: () => void; let entered!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    const called = new Promise<void>(resolve => { entered = resolve; });
    provider.dispatch.mockImplementation(async () => { entered(); await barrier; return { accountId, ok: true, providerPostId: "123_456" }; });
    const publish = publishPostNow(tenantId, post.id);
    try {
      await called;
      await expect(updatePost(tenantId, post.id, { caption: "Stale change", expectedUpdatedAt: opened.updatedAt })).rejects.toMatchObject({ statusCode: 409 });
    } finally { release(); await publish; }
    expect(provider.dispatch).toHaveBeenCalledTimes(1);
    expect(await getPost(tenantId, post.id)).toMatchObject({ status: "PUBLISHED", caption: "Saved original", commentTargets: [{ platform: "FACEBOOK", providerPostId: "123_456" }] });
  });
});
