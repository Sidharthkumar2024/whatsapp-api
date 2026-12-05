import { expect, it, vi } from "vitest";

const { accounts, posts, create, findFirst, update } = vi.hoisted(() => ({
  accounts: vi.fn(), posts: vi.fn(), create: vi.fn(), findFirst: vi.fn(), update: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: {
  socialAccount: { findMany: accounts },
  socialPost: { findMany: posts, create, findFirst, updateMany: update },
} }));

import { createPost, listPosts, updatePost } from "./social.service";

it("saves owned LinkedIn media and rejects foreign media or an expired schedule before creating", async () => {
  vi.clearAllMocks();
  const upload = "nexaflow-social://tenant-a/21fa5123-abcd-4123-abcd-123456789012.jpg";
  accounts.mockResolvedValue([{ id: "li", platform: "LINKEDIN", status: "CONNECTED", oauthAccessExpiresAt: new Date("2100-01-01T00:00:00Z") }]);
  create.mockImplementation(async ({ data }) => ({ ...data, id: "created", results: null, createdAt: new Date(), updatedAt: new Date() }));
  await expect(createPost("tenant-a", { title: "Photo", caption: "Our update", mediaUrls: [upload], targetAccountIds: ["li"], scheduledAt: "2099-12-25T12:30:00Z" })).resolves.toMatchObject({ format: "FEED", mediaCount: 1, status: "SCHEDULED" });
  expect(create.mock.calls[0][0].data).toMatchObject({ tenantId: "tenant-a", mediaUrls: [upload], targetAccountIds: ["li"] });
  create.mockClear();
  await expect(createPost("tenant-a", { caption: "Foreign", mediaUrls: [upload.replace("tenant-a", "tenant-b")], targetAccountIds: ["li"] })).rejects.toMatchObject({ statusCode: 400 });
  accounts.mockResolvedValue([{ id: "li", platform: "LINKEDIN", status: "CONNECTED", oauthAccessExpiresAt: new Date("2099-01-01T00:00:00Z") }]);
  await expect(createPost("tenant-a", { caption: "Expired schedule", targetAccountIds: ["li"], scheduledAt: "2099-12-25T12:30:00Z" })).rejects.toMatchObject({ statusCode: 400 });
  expect(create).not.toHaveBeenCalled();
});

it("shows historical post target platforms without returning an unowned account or its credentials", async () => {
  const time = new Date("2026-11-28T10:00:00Z");
  posts.mockResolvedValue([{
    id: "post-a", caption: "Scheduled copy", mediaUrls: [], status: "SCHEDULED",
    targetAccountIds: ["own", "foreign-or-missing"], scheduledAt: time, createdAt: time, updatedAt: time,
  }]);
  accounts.mockResolvedValue([{ id: "own", platform: "LINKEDIN" }]);

  await expect(listPosts("tenant-a")).resolves.toEqual([{
    id: "post-a", title: null, format: "FEED", captionPreview: "Scheduled copy", locationId: null, mediaCount: 0, targetCount: 2, scheduledAt: time.toISOString(),
    status: "SCHEDULED", createdAt: time.toISOString(), updatedAt: time.toISOString(), editable: true,
    mediaPreviewUrl: null, publishingUncertain: false, targets: [{ id: "own", platform: "LINKEDIN" }],
  }]);
  expect(posts).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a" } }));
  expect(accounts).toHaveBeenCalledWith({
    where: { tenantId: "tenant-a", id: { in: ["own", "foreign-or-missing"] } },
    select: { id: true, platform: true },
  });
});

it("stores an exact place ID on drafts and scheduled posts and returns it in the list", async () => {
  const time = new Date("2026-11-28T10:00:00Z");
  const scheduledAt = "2099-12-25T10:30:00Z";
  const locationId = "9007199254740993";
  const rows: object[] = [];
  create.mockImplementation(async ({ data }) => {
    const saved = { ...data, id: `post-${rows.length + 1}`, createdAt: time, updatedAt: time };
    rows.push(saved);
    return saved;
  });
  posts.mockResolvedValue(rows);

  await expect(createPost("tenant-a", { caption: "Draft", locationId })).resolves.toMatchObject({
    locationId, status: "DRAFT", scheduledAt: null,
  });
  await expect(createPost("tenant-a", { caption: "Scheduled", locationId, scheduledAt })).resolves.toMatchObject({
    locationId, status: "SCHEDULED", scheduledAt: new Date(scheduledAt).toISOString(),
  });
  await expect(listPosts("tenant-a")).resolves.toMatchObject([{ locationId }, { locationId }]);
});

it("keeps a saved place on a caption edit and allows deleting it explicitly", async () => {
  const time = new Date("2026-11-28T10:00:00Z");
  const saved = {
    id: "post-a", caption: "Draft", locationId: "9007199254740993", status: "DRAFT",
    mediaUrls: [], targetAccountIds: [], scheduledAt: null, createdAt: time, updatedAt: time,
  };
  let row = saved;
  findFirst.mockImplementation(async () => row);
  update.mockImplementation(async ({ data }) => {
    row = { ...row, ...data };
    return { count: 1 };
  });

  await expect(updatePost("tenant-a", row.id, { caption: "Edited" })).resolves.toMatchObject({
    captionPreview: "Edited", locationId: saved.locationId,
  });
  expect(findFirst).toHaveBeenLastCalledWith({ where: { id: row.id, tenantId: "tenant-a" } });
  expect(update).toHaveBeenLastCalledWith({
    where: { id: row.id, tenantId: "tenant-a", status: "DRAFT", updatedAt: time },
    data: { caption: "Edited", updatedAt: expect.any(Date) },
  });
  await expect(updatePost("tenant-a", row.id, { locationId: null })).resolves.toMatchObject({ locationId: null });
});

it("rejects a scheduled YouTube post without its channel-specific settings", async () => {
  accounts.mockResolvedValueOnce([{ id: "youtube-channel", platform: "YOUTUBE" }]);
  const savedCount = create.mock.calls.length;
  await expect(createPost("tenant-a", {
    title: "Video", caption: "Description", format: "VIDEO", targetAccountIds: ["youtube-channel"], scheduledAt: "2099-12-25T10:30:00Z",
  })).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/YouTube.*settings/) });
  expect(create).toHaveBeenCalledTimes(savedCount);
});
