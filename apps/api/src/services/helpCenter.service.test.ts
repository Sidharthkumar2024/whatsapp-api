import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  count: vi.fn(),
  findMany: vi.fn(),
  groupBy: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    helpArticle: {
      findUnique: mocks.findUnique,
      findFirst: mocks.findFirst,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
      count: mocks.count,
      findMany: mocks.findMany,
      groupBy: mocks.groupBy,
    },
    $transaction: mocks.$transaction,
  },
}));

import {
  buildExcerpt,
  createArticle,
  getPublishedArticleBySlug,
  groupArticlesByCategory,
  listArticles,
  listPublishedArticles,
  slugify,
} from "./helpCenter.service";

function dbArticle(overrides: Record<string, unknown> = {}) {
  return {
    id: "a1",
    tenantId: "t1",
    title: "Title",
    slug: "title",
    category: "General",
    locale: "en",
    content: "Body content here.",
    excerpt: "Body content here.",
    status: "DRAFT",
    authorName: null,
    views: 0,
    publishedAt: null,
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    updatedAt: new Date("2026-06-02T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    expect(slugify("How do I Reset my Password?")).toBe("how-do-i-reset-my-password");
  });
  it("trims leading/trailing separators and collapses runs", () => {
    expect(slugify("  --Hello___World!!  ")).toBe("hello-world");
  });
  it("falls back to 'untitled' when nothing usable remains", () => {
    expect(slugify("!!!")).toBe("untitled");
  });
});

describe("buildExcerpt", () => {
  it("returns short content unchanged with whitespace collapsed", () => {
    expect(buildExcerpt("hello   world")).toBe("hello world");
  });
  it("truncates long content with an ellipsis", () => {
    const out = buildExcerpt("x".repeat(200), 50);
    expect(out.length).toBe(50);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("createArticle", () => {
  it("rejects a duplicate slug for the same locale", async () => {
    mocks.findUnique.mockResolvedValue(dbArticle());
    await expect(
      createArticle("t1", { title: "Title", content: "Body" }),
    ).rejects.toThrow(/already exists/i);
  });

  it("creates a DRAFT with derived slug + excerpt by default", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbArticle(args.data),
    );
    const a = await createArticle("t1", { title: "My First Post", content: "  Long body  " });
    expect(a.slug).toBe("my-first-post");
    expect(a.status).toBe("DRAFT");
    expect(a.excerpt).toBe("Long body");
  });

  it("publishes immediately when publish=true", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbArticle(args.data),
    );
    const a = await createArticle("t1", { title: "Live", content: "x", publish: true });
    expect(a.status).toBe("PUBLISHED");
    expect(a.publishedAt).not.toBeNull();
  });
});

describe("listArticles", () => {
  it("clamps page size to 100 and floors page to 1", async () => {
    mocks.$transaction.mockResolvedValue([1, [dbArticle()]]);
    const res = await listArticles("t1", { limit: 9999, page: 0 });
    expect(res.pagination.limit).toBe(100);
    expect(res.pagination.page).toBe(1);
    expect(res.articles).toHaveLength(1);
  });
});

describe("groupArticlesByCategory", () => {
  it("groups by category preserving first-seen order", () => {
    const grouped = groupArticlesByCategory([
      { category: "Billing", slug: "a" },
      { category: "General", slug: "b" },
      { category: "Billing", slug: "c" },
    ]);
    expect(grouped.map((g) => g.category)).toEqual(["Billing", "General"]);
    expect(grouped[0].articles).toHaveLength(2);
  });
});

describe("listPublishedArticles", () => {
  it("filters to PUBLISHED and returns summaries without content", async () => {
    mocks.findMany.mockResolvedValue([dbArticle({ status: "PUBLISHED" })]);
    const res = await listPublishedArticles("t1", {});
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: "PUBLISHED" }) }),
    );
    expect(res[0]).not.toHaveProperty("content");
    expect(res[0].slug).toBe("title");
  });
});

describe("getPublishedArticleBySlug", () => {
  it("404s when no published article matches", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(getPublishedArticleBySlug("t1", "missing")).rejects.toThrow("not found");
  });

  it("increments views and returns full content", async () => {
    mocks.findFirst.mockResolvedValue(
      dbArticle({ status: "PUBLISHED", views: 5, content: "Body" }),
    );
    mocks.update.mockResolvedValue({});
    const res = await getPublishedArticleBySlug("t1", "title");
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "a1" },
      data: { views: { increment: 1 } },
    });
    expect(res.views).toBe(6);
    expect(res.content).toBe("Body");
  });
});
