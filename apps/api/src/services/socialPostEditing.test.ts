import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ find: vi.fn(), accounts: vi.fn(), create: vi.fn(), update: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: {
  socialPost: { findFirst: m.find, create: m.create, updateMany: m.update }, socialAccount: { findMany: m.accounts },
} }));
import { clonePost, createPost, getPost, updatePost } from "./social.service";
const time = new Date("2026-12-03T00:00:00Z");
const row = { id: "source", tenantId: "tenant-a", title: "Launch", format: "FEED", caption: "Full saved caption", mediaUrls: ["https://example.test/photo.jpg"], targetAccountIds: ["owned", "foreign"], locationId: "123", status: "PUBLISHED", scheduledAt: time, results: [{ accountId: "owned", ok: true, providerPostId: "111_222" }], youtubeOptions: null, createdAt: time, updatedAt: time };
beforeEach(() => {
  vi.resetAllMocks(); m.find.mockResolvedValue(row); m.accounts.mockResolvedValue([{ id: "owned", platform: "FACEBOOK", handle: "Page", status: "CONNECTED" }]);
  m.create.mockImplementation(async ({ data }) => { const copy = { ...row, ...data, id: "copy", results: null }; m.find.mockResolvedValue(copy); return copy; });
  m.update.mockResolvedValue({ count: 1 });
});

it("reads complete content with scoped safe accounts and confirmed comment IDs", async () => {
  expect(await getPost("tenant-a", "source")).toMatchObject({ caption: row.caption, mediaUrls: row.mediaUrls, editable: false, commentTargets: [{ platform: "FACEBOOK", providerPostId: "111_222" }] });
  expect(m.find).toHaveBeenCalledWith({ where: { id: "source", tenantId: "tenant-a" } });
  expect(m.accounts.mock.calls[0][0].select).toEqual({ id: true, platform: true, handle: true, status: true });
});

it("clones into an unscheduled draft with owned targets and no source publishing receipts", async () => {
  expect(await clonePost("tenant-a", "source")).toMatchObject({ id: "copy", status: "DRAFT", scheduledAt: null, targetAccountIds: ["owned"], editable: true });
  expect(m.create.mock.calls[0][0].data).toMatchObject({ tenantId: "tenant-a", caption: row.caption, mediaUrls: row.mediaUrls, status: "DRAFT", scheduledAt: null, targetAccountIds: ["owned"] });
  expect(m.create.mock.calls[0][0].data.results).not.toEqual(row.results);
});

it("refuses foreign/missing post detail and clone without any create", async () => {
  m.find.mockResolvedValue(null);
  await expect(getPost("tenant-b", "source")).rejects.toMatchObject({ statusCode: 404 });
  await expect(clonePost("tenant-b", "source")).rejects.toMatchObject({ statusCode: 404 });
  expect(m.create).not.toHaveBeenCalled();
});

it.each(["PUBLISHING", "PROCESSING", "PUBLISHED", "FAILED"])("never edits %s receipt history", async status => {
  m.find.mockResolvedValue({ ...row, status });
  await expect(updatePost("tenant-a", "source", { caption: "Changed" })).rejects.toMatchObject({ statusCode: 409 });
  expect(m.update).not.toHaveBeenCalled();
});

it("rejects a draft with uncertain prior receipts and an editor with a stale revision", async () => {
  m.find.mockResolvedValue({ ...row, status: "DRAFT" });
  await expect(updatePost("tenant-a", "source", { caption: "Changed" })).rejects.toMatchObject({ statusCode: 409 });
  m.find.mockResolvedValue({ ...row, status: "DRAFT", results: null });
  await expect(updatePost("tenant-a", "source", { caption: "Changed", expectedUpdatedAt: new Date(time.getTime() - 1).toISOString() })).rejects.toMatchObject({ statusCode: 409 });
  expect(m.update).not.toHaveBeenCalled();
});

it("reschedules with the exact revision and atomically loses to a publisher claim", async () => {
  m.find.mockResolvedValue({ ...row, status: "SCHEDULED", results: null }); m.update.mockResolvedValue({ count: 0 });
  await expect(updatePost("tenant-a", "source", { scheduledAt: "2099-12-25T10:30:00Z", expectedUpdatedAt: time.toISOString() })).rejects.toMatchObject({ statusCode: 409 });
  expect(m.update.mock.calls[0][0]).toMatchObject({ where: { id: "source", tenantId: "tenant-a", status: "SCHEDULED", updatedAt: time }, data: { status: "SCHEDULED", scheduledAt: new Date("2099-12-25T10:30:00Z") } });
  expect(m.update.mock.calls[0][0].data.updatedAt.getTime()).toBeGreaterThan(time.getTime());
});

it("rejects a past reschedule before saving", async () => {
  m.find.mockResolvedValue({ ...row, status: "SCHEDULED", results: null });
  await expect(updatePost("tenant-a", "source", { scheduledAt: "2000-01-01T10:30:00Z" })).rejects.toMatchObject({ statusCode: 400 });
  expect(m.update).not.toHaveBeenCalled();
});

it.each(["2000-01-01T10:30:00Z", "not-a-date"])("rejects an invalid/expired new schedule before any write (%s)", async scheduledAt => {
  await expect(createPost("tenant-a", { caption: "Draft", scheduledAt })).rejects.toMatchObject({ statusCode: 400 });
  expect(m.accounts).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled();
});

it("rejects a schedule whose instant has expired by the time the create request arrives", async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(time.getTime() + 1);
  try { await expect(createPost("tenant-a", { caption: "Draft", scheduledAt: time.toISOString() })).rejects.toMatchObject({ statusCode: 400 }); }
  finally { clock.mockRestore(); }
  expect(m.create).not.toHaveBeenCalled();
});
