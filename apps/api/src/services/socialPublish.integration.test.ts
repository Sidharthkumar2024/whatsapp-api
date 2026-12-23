import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";

const provider = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock("./socialDispatch", () => ({ dispatchOne: provider.dispatch }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: vi.fn(async () => undefined) }));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: (value: string) => value }));
vi.mock("../lib/queue", () => ({ QueueNames: {}, getQueueConnection: vi.fn(), getSocialPublishQueue: vi.fn(), trackWorker: vi.fn() }));
import { publishDuePosts, publishPostNow } from "./socialPublish.service";

describe.skipIf(process.env.NEXAFLOW_SOCIAL_PUBLISH_DB_TEST !== "1")("Social publish receipts on disposable PostgreSQL", () => {
  const tenantId = `social-publish-fixture-${randomUUID()}`;
  let accountIds: string[] = [];

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_commerce_social_publish_\d+$/.test(url.pathname)) throw new Error("A disposable local Social Publishing database is required.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (override && new URL(override).href !== url.href) throw new Error("Database overrides must use the same disposable Social Publishing database.");
    }
    await prisma.tenant.create({ data: { id: tenantId, name: tenantId, status: "ACTIVE" } });
    const accounts = await Promise.all(["a", "b"].map(handle => prisma.socialAccount.create({ data: {
      tenantId, platform: "FACEBOOK", handle, externalId: "fixture-page-" + handle, accessToken: "fixture-token-no-provider-use", status: "CONNECTED",
    } })));
    accountIds = accounts.map(account => account.id);
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    await prisma.socialPost.deleteMany({ where: { tenantId } });
  });

  it("resumes persisted provider processing with the same video container", async () => {
    const post = await prisma.socialPost.create({ data: {
      tenantId, title: "Video", caption: "Ready later", format: "VIDEO",
      mediaUrls: ["https://example.test/clip.mp4"], targetAccountIds: [accountIds[0]],
    } });
    provider.dispatch.mockResolvedValueOnce({ accountId: accountIds[0], ok: false, pendingProviderId: "container-seven" });
    await expect(publishPostNow(tenantId, post.id)).resolves.toMatchObject({ status: "PROCESSING" });
    const parked = await prisma.socialPost.findUniqueOrThrow({ where: { id: post.id } });
    expect(parked.results).toMatchObject([{ accountId: accountIds[0], pendingProviderId: "container-seven" }]);
    provider.dispatch.mockResolvedValueOnce({ accountId: accountIds[0], ok: true, providerPostId: "published-post" });
    expect(await publishDuePosts(new Date(parked.updatedAt.getTime() + 60_000))).toBe(1);
    expect(provider.dispatch.mock.lastCall?.[1]).toMatchObject({ pendingProviderId: "container-seven" });
    await expect(prisma.socialPost.findUniqueOrThrow({ where: { id: post.id } })).resolves.toMatchObject({
      status: "PUBLISHED", results: [{ providerPostId: "published-post" }],
    });
  });
  afterAll(async () => {
    if (accountIds.length) {
      await prisma.socialPost.deleteMany({ where: { tenantId } });
      await prisma.socialAccount.deleteMany({ where: { tenantId, id: { in: accountIds } } });
    }
    await prisma.tenant.deleteMany({ where: { id: tenantId, name: tenantId } });
    await prisma.$disconnect();
  });

  it("claims a racing manual/scan job once and retries only an explicitly rejected target", async () => {
    let rejectSecond = true;
    provider.dispatch.mockImplementation(async account => {
      await new Promise(resolve => setTimeout(resolve, 20));
      return account.id === accountIds[1] && rejectSecond
        ? { accountId: account.id, ok: false, outcomeUncertain: false, error: "fixture explicit Graph rejection" }
        : { accountId: account.id, ok: true, providerPostId: "confirmed-" + account.id };
    });
    const post = await prisma.socialPost.create({ data: {
      tenantId, caption: "Fixed integration fixture", mediaUrls: [], targetAccountIds: accountIds,
      status: "SCHEDULED", scheduledAt: new Date(Date.now() - 60_000),
    } });
    await expect(publishPostNow("another-tenant", post.id)).rejects.toMatchObject({ statusCode: 404 });
    const competing = await Promise.allSettled([publishPostNow(tenantId, post.id), publishDuePosts(new Date())]);
    expect(competing.some(result => result.status === "fulfilled")).toBe(true);
    expect(provider.dispatch.mock.calls.map(([account]) => account.id)).toEqual(accountIds);
    const first = await prisma.socialPost.findUniqueOrThrow({ where: { id: post.id } });
    expect(first.status).toBe("FAILED");
    expect(first.results).toMatchObject([{ accountId: accountIds[0], ok: true, providerPostId: "confirmed-" + accountIds[0] }, { accountId: accountIds[1], ok: false, outcomeUncertain: false }]);
    rejectSecond = false;
    await expect(publishPostNow(tenantId, post.id)).resolves.toMatchObject({ status: "PUBLISHED" });
    expect(provider.dispatch.mock.calls.map(([account]) => account.id)).toEqual([...accountIds, accountIds[1]]);
    await publishPostNow(tenantId, post.id);
    expect(provider.dispatch).toHaveBeenCalledTimes(3);
  });

  it("persists an uncertain write and blocks every subsequent manual or scheduled replay", async () => {
    provider.dispatch.mockResolvedValue({ accountId: accountIds[0], ok: false, outcomeUncertain: true, error: "fixture timeout after provider may accept" });
    const post = await prisma.socialPost.create({ data: { tenantId, caption: "Uncertain fixture", mediaUrls: [], targetAccountIds: [accountIds[0]] } });
    await expect(publishPostNow(tenantId, post.id)).resolves.toMatchObject({ status: "FAILED", results: [{ outcomeUncertain: true }] });
    await expect(publishPostNow(tenantId, post.id)).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(/check.*provider/i) });
    await prisma.socialPost.update({ where: { id: post.id }, data: { status: "SCHEDULED", scheduledAt: new Date(Date.now() - 60_000) } });
    expect(await publishDuePosts(new Date())).toBe(1);
    expect(provider.dispatch).toHaveBeenCalledTimes(1);
    const stored = await prisma.socialPost.findUniqueOrThrow({ where: { id: post.id } });
    expect(stored.status).toBe("FAILED"); expect(stored.results).toMatchObject([{ outcomeUncertain: true }]);
  });
});
