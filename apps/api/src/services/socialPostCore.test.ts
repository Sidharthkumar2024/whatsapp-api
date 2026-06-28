import { describe, expect, it } from "vitest";
import {
  dueScheduledPosts,
  isPostDue,
  reducePublishResults,
  resolveInitialStatus,
  summarizePost,
  type PostRow,
} from "./socialPostCore";

const row = (over: Partial<PostRow>): PostRow => ({
  id: "p",
  caption: "hi",
  mediaUrls: [],
  targetAccountIds: [],
  scheduledAt: null,
  status: "DRAFT",
  results: null,
  createdAt: new Date("2026-06-28T00:00:00Z"),
  updatedAt: new Date("2026-06-28T00:00:00Z"),
  ...over,
});

describe("resolveInitialStatus", () => {
  it("SCHEDULED with a time, DRAFT without", () => {
    expect(resolveInitialStatus(new Date("2026-07-01T00:00:00Z"))).toBe("SCHEDULED");
    expect(resolveInitialStatus(null)).toBe("DRAFT");
  });
});

describe("isPostDue", () => {
  const now = new Date("2026-06-28T12:00:00Z");
  it("true only for SCHEDULED posts whose time has passed", () => {
    expect(isPostDue("SCHEDULED", new Date("2026-06-28T11:00:00Z"), now)).toBe(true);
    expect(isPostDue("SCHEDULED", new Date("2026-06-28T13:00:00Z"), now)).toBe(false);
  });
  it("false for non-scheduled statuses or null time", () => {
    expect(isPostDue("DRAFT", new Date("2026-06-28T11:00:00Z"), now)).toBe(false);
    expect(isPostDue("PUBLISHED", new Date("2026-06-28T11:00:00Z"), now)).toBe(false);
    expect(isPostDue("SCHEDULED", null, now)).toBe(false);
  });
});

describe("dueScheduledPosts", () => {
  it("returns only due SCHEDULED posts, oldest-scheduled first", () => {
    const now = new Date("2026-06-28T12:00:00Z");
    const rows = [
      row({ id: "late", status: "SCHEDULED", scheduledAt: new Date("2026-06-28T11:30:00Z") }),
      row({ id: "early", status: "SCHEDULED", scheduledAt: new Date("2026-06-28T10:00:00Z") }),
      row({ id: "future", status: "SCHEDULED", scheduledAt: new Date("2026-06-29T00:00:00Z") }),
      row({ id: "draft", status: "DRAFT", scheduledAt: new Date("2026-06-28T10:00:00Z") }),
    ];
    expect(dueScheduledPosts(rows, now).map((r) => r.id)).toEqual(["early", "late"]);
  });
});

describe("reducePublishResults", () => {
  it("PUBLISHED when all targets succeed", () => {
    const r = reducePublishResults([
      { accountId: "a", ok: true },
      { accountId: "b", ok: true },
    ]);
    expect(r.status).toBe("PUBLISHED");
  });
  it("FAILED when any target fails", () => {
    expect(
      reducePublishResults([
        { accountId: "a", ok: true },
        { accountId: "b", ok: false, error: "no token" },
      ]).status,
    ).toBe("FAILED");
  });
  it("FAILED when there are no targets", () => {
    expect(reducePublishResults([]).status).toBe("FAILED");
  });
});

describe("summarizePost", () => {
  it("trims caption to a preview and counts media/targets", () => {
    const s = summarizePost(
      row({ caption: "x".repeat(200), mediaUrls: ["a", "b"], targetAccountIds: ["t1"] }),
    );
    expect(s.captionPreview.endsWith("…")).toBe(true);
    expect(s.captionPreview.length).toBe(141);
    expect(s).toMatchObject({ mediaCount: 2, targetCount: 1, status: "DRAFT" });
  });
});
