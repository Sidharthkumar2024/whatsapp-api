import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ read: vi.fn(), scan: vi.fn(), write: vi.fn(), remove: vi.fn(), accounts: vi.fn(), dispatch: vi.fn(), available: vi.fn(), active: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  socialPost: { findFirst: m.read, findMany: m.scan, updateMany: m.write, deleteMany: m.remove }, socialAccount: { findMany: m.accounts },
} }));
vi.mock("./socialDispatch", () => ({ dispatchOne: m.dispatch }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: m.available }));
vi.mock("./socialPublishAccess.service", () => ({ assertSocialWorkspaceActive: m.active, assertLinkedInPublishClaim: vi.fn() }));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: (value: string) => value }));
vi.mock("../lib/queue", () => ({ QueueNames: {}, getQueueConnection: vi.fn(), getSocialPublishQueue: vi.fn(), trackWorker: vi.fn() }));

import { publishDuePosts, publishPostNow } from "./socialPublish.service";
import { deletePost, updatePost } from "./social.service";

const now = new Date("2026-11-28T12:00:00.000Z");
function basePost() {
  return { id: "post", tenantId: "tenant-a", caption: "Saved caption", locationId: "meta-place", mediaUrls: ["https://media.example.test/image.jpg"], targetAccountIds: ["a"],
    format: "FEED" as "FEED" | "VIDEO", title: null as string | null,
    scheduledAt: new Date("2026-11-28T11:00:00.000Z"), status: "SCHEDULED", results: null as unknown, createdAt: now, updatedAt: now };
}
let row = basePost();
function matches(where: Record<string, any>) {
  return where.id === row.id && (!where.tenantId || where.tenantId === row.tenantId) && (!where.status || where.status === row.status)
    && (!where.updatedAt || where.updatedAt.getTime() === row.updatedAt.getTime())
    && (!where.scheduledAt?.lte || row.scheduledAt <= where.scheduledAt.lte);
}

beforeEach(() => {
  vi.clearAllMocks(); row = basePost();
  m.read.mockImplementation(async ({ where }) => matches(where) ? structuredClone(row) : null);
  m.scan.mockImplementation(async () => ["SCHEDULED", "PROCESSING"].includes(row.status) ? [structuredClone(row)] : []);
  m.write.mockImplementation(async ({ where, data }) => {
    if (!matches(where)) return { count: 0 };
    Object.assign(row, structuredClone(data)); return { count: 1 };
  });
  m.remove.mockResolvedValue({ count: 1 });
  m.accounts.mockResolvedValue(["a", "b"].map(id => ({ id, tenantId: "tenant-a", platform: "FACEBOOK", handle: id, status: "CONNECTED", externalId: "page-" + id, accessToken: "fixture-only" })));
  m.available.mockResolvedValue(undefined);
  m.active.mockResolvedValue(undefined);
  m.dispatch.mockImplementation(async account => ({ accountId: account.id, ok: true, providerPostId: "provider-" + account.id }));
});

describe("social publish single-writer and per-target receipts", () => {
  it("does not dispatch when the workspace or parent was suspended after scheduling", async () => {
    m.active.mockRejectedValueOnce(new Error("suspended"));
    await expect(publishPostNow("tenant-a", "post")).resolves.toMatchObject({ status: "FAILED" });
    expect(m.dispatch).not.toHaveBeenCalled();
    expect(row.results).toMatchObject([{ accountId: "a", ok: false, outcomeUncertain: false }]);
  });
  it("racing manual and due publishers dispatch once and keep the final provider id", async () => {
    const outcomes = await Promise.allSettled([publishPostNow("tenant-a", "post"), publishDuePosts(now)]);
    expect(outcomes.some(result => result.status === "fulfilled")).toBe(true);
    expect(m.dispatch).toHaveBeenCalledTimes(1);
    expect(m.dispatch).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }), { caption: "Saved caption", locationId: "meta-place", mediaUrls: ["https://media.example.test/image.jpg"] });
    expect(row.status).toBe("PUBLISHED");
    expect(row.results).toEqual([{ accountId: "a", ok: true, providerPostId: "provider-a", outcomeUncertain: false }]);
    await expect(publishPostNow("tenant-a", "post")).resolves.toMatchObject({ status: "PUBLISHED" });
    expect(m.dispatch).toHaveBeenCalledTimes(1);
  });

  it("checkpoints before dispatch and retries only a target explicitly rejected by the provider", async () => {
    row.targetAccountIds = ["a", "b"];
    m.dispatch.mockImplementation(async account => {
      expect(row.results).toEqual(expect.arrayContaining([{ accountId: account.id, ok: false, outcomeUncertain: true, error: expect.stringMatching(/check.*provider/i) }]));
      return account.id === "a" ? { accountId: "a", ok: true, providerPostId: "confirmed-a" }
        : { accountId: "b", ok: false, outcomeUncertain: false, error: "secret-provider-message" };
    });
    await expect(publishPostNow("tenant-a", "post")).resolves.toMatchObject({ status: "FAILED" });
    expect(JSON.stringify(row.results)).not.toContain("secret-provider-message");
    m.dispatch.mockResolvedValue({ accountId: "b", ok: true, providerPostId: "confirmed-b" });
    await expect(publishPostNow("tenant-a", "post")).resolves.toEqual({ status: "PUBLISHED", results: [
      { accountId: "a", ok: true, providerPostId: "confirmed-a", outcomeUncertain: false },
      { accountId: "b", ok: true, providerPostId: "confirmed-b", outcomeUncertain: false },
    ] });
    expect(m.dispatch.mock.calls.map(([account]) => account.id)).toEqual(["a", "b", "b"]);
  });

  it("waits for an accepted Reel container and polls the same media without reposting a confirmed target", async () => {
    row.format = "VIDEO";
    row.title = "Demo video";
    row.mediaUrls = ["https://media.example.test/video.mp4"];
    row.targetAccountIds = ["a", "b"];
    m.accounts.mockResolvedValue(["a", "b"].map(id => ({
      id, platform: id === "a" ? "FACEBOOK" : "INSTAGRAM", status: "CONNECTED", externalId: "1", accessToken: "fixture",
    })));
    m.dispatch.mockImplementation(async (account, post) => account.id === "b" && !post.pendingProviderId
      ? { accountId: "b", ok: false, pendingProviderId: "original-container" }
      : { accountId: account.id, ok: true, providerPostId: `receipt-${account.id}` });

    await expect(publishPostNow("tenant-a", "post")).resolves.toMatchObject({ status: "PROCESSING" });
    await expect(publishPostNow("tenant-a", "post")).resolves.toMatchObject({ status: "PROCESSING" });
    expect(await publishDuePosts(new Date(row.updatedAt.getTime() + 30_000))).toBe(0);
    expect(await publishDuePosts(new Date(row.updatedAt.getTime() + 60_000))).toBe(1);
    expect(m.dispatch.mock.calls.map(([account]) => account.id)).toEqual(["a", "b", "b"]);
    expect(m.dispatch.mock.lastCall?.[1]).toMatchObject({ format: "VIDEO", title: "Demo video", pendingProviderId: "original-container" });
    expect(row).toMatchObject({ status: "PUBLISHED", results: [{ providerPostId: "receipt-a" }, { providerPostId: "receipt-b" }] });
  });

  it.each(["network", "no final receipt"])("blocks manual and scheduled resend after %s", async mode => {
    m.dispatch.mockResolvedValue(mode === "network" ? { accountId: "a", ok: false, outcomeUncertain: true, error: "fixture-secret" } : { accountId: "a", ok: true });
    const outcome = await publishPostNow("tenant-a", "post");
    expect(outcome).toMatchObject({ status: "FAILED", results: [{ ok: false, outcomeUncertain: true }] });
    await expect(publishPostNow("tenant-a", "post")).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(/check.*provider/i) });
    row.status = "SCHEDULED"; // Even a reschedule cannot silently clear uncertainty.
    expect(await publishDuePosts(now)).toBe(1);
    expect(row.status).toBe("FAILED");
    expect(m.dispatch).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(row.results)).not.toContain("fixture-secret");
  });

  it("a database interruption after the provider write retains the pre-write hold", async () => {
    let count = 0;
    const save = m.write.getMockImplementation()!;
    m.write.mockImplementation(async input => { if (++count === 3) throw new Error("checkpoint unavailable"); return save(input); });
    await expect(publishPostNow("tenant-a", "post")).rejects.toThrow("checkpoint unavailable");
    expect(row.status).toBe("PUBLISHING");
    expect(row.results).toMatchObject([{ outcomeUncertain: true }]);
    await expect(publishPostNow("tenant-a", "post")).rejects.toMatchObject({ statusCode: 409 });
    expect(await publishDuePosts(now)).toBe(0);
    expect(m.dispatch).toHaveBeenCalledTimes(1);
  });

  it.each([[{ accountId: "a", ok: true }], [{ accountId: "a", ok: false, error: "legacy unknown" }]])("does not reinterpret legacy result %j as safe to resend", async result => {
    row.status = "FAILED"; row.results = [result];
    await expect(publishPostNow("tenant-a", "post")).rejects.toMatchObject({ statusCode: 409 });
    expect(m.dispatch).not.toHaveBeenCalled();
  });

  it("deduplicates repeated target ids and rejects another tenant before account lookup", async () => {
    row.targetAccountIds = ["a", "a"];
    await expect(publishPostNow("tenant-b", "post")).rejects.toMatchObject({ statusCode: 404 });
    expect(m.accounts).not.toHaveBeenCalled();
    await publishPostNow("tenant-a", "post");
    expect(m.dispatch).toHaveBeenCalledTimes(1);
    expect(m.accounts).toHaveBeenCalledWith({ where: { tenantId: "tenant-a", id: { in: ["a"] } } });
  });

  it("rechecks due time and channel availability before a provider write", async () => {
    row.scheduledAt = new Date("2026-11-29T12:00:00Z");
    expect(await publishDuePosts(now)).toBe(0);
    m.available.mockRejectedValue(new Error("disabled"));
    await expect(publishPostNow("tenant-a", "post")).resolves.toMatchObject({ status: "FAILED", results: [{ outcomeUncertain: false }] });
    expect(m.dispatch).not.toHaveBeenCalled();
  });

  it.each(["PUBLISHING", "PROCESSING"])("does not reopen a %s post through edit or delete", async status => {
    row.status = status;
    await expect(updatePost("tenant-a", "post", { caption: "Changed" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(deletePost("tenant-a", "post")).rejects.toMatchObject({ statusCode: 409 });
    expect(m.write).not.toHaveBeenCalled(); expect(m.remove).not.toHaveBeenCalled();
  });

  it("an edit racing the publish claim cannot change its payload or status", async () => {
    m.write.mockImplementationOnce(async () => { row.status = "PUBLISHING"; return { count: 0 }; });
    await expect(updatePost("tenant-a", "post", { caption: "Changed", scheduledAt: "2099-12-25T12:00:00Z" })).rejects.toMatchObject({ statusCode: 409 });
    expect(row.caption).toBe("Saved caption"); expect(row.status).toBe("PUBLISHING");
  });
});
