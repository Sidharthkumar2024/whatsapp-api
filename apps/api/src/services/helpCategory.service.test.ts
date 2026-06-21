import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  catFindUnique: vi.fn(),
  catFindFirst: vi.fn(),
  catFindMany: vi.fn(),
  catCreate: vi.fn(),
  catUpdate: vi.fn(),
  catDelete: vi.fn(),
  articleGroupBy: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    helpCategory: {
      findUnique: mocks.catFindUnique,
      findFirst: mocks.catFindFirst,
      findMany: mocks.catFindMany,
      create: mocks.catCreate,
      update: mocks.catUpdate,
      delete: mocks.catDelete,
    },
    helpArticle: { groupBy: mocks.articleGroupBy },
    $transaction: mocks.$transaction,
  },
}));

import {
  createCategory,
  deleteCategory,
  listCategories,
  mergeCategoryCounts,
  updateCategory,
} from "./helpCategory.service";

function dbCat(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    tenantId: "t1",
    name: "Billing",
    slug: "billing",
    description: null,
    locale: "en",
    sortOrder: 0,
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    updatedAt: new Date("2026-06-02T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("mergeCategoryCounts", () => {
  it("attaches counts by name, defaulting missing to 0", () => {
    const out = mergeCategoryCounts(
      [dbCat({ name: "Billing" }), dbCat({ id: "c2", name: "General" })],
      { Billing: 3 },
    );
    expect(out[0]).toMatchObject({ name: "Billing", articleCount: 3 });
    expect(out[1]).toMatchObject({ name: "General", articleCount: 0 });
  });

  it("serializes dates to ISO", () => {
    const [c] = mergeCategoryCounts([dbCat()], {});
    expect(c.createdAt).toBe("2026-06-01T00:00:00.000Z");
  });
});

describe("listCategories", () => {
  it("merges live article counts onto categories", async () => {
    mocks.catFindMany.mockResolvedValue([
      dbCat({ name: "Billing" }),
      dbCat({ id: "c2", name: "General" }),
    ]);
    mocks.articleGroupBy.mockResolvedValue([{ category: "Billing", _count: { _all: 4 } }]);
    const res = await listCategories("t1");
    expect(res.find((c) => c.name === "Billing")?.articleCount).toBe(4);
    expect(res.find((c) => c.name === "General")?.articleCount).toBe(0);
  });
});

describe("createCategory", () => {
  it("rejects a duplicate slug", async () => {
    mocks.catFindUnique.mockResolvedValue(dbCat());
    await expect(createCategory("t1", { name: "Billing" })).rejects.toThrow(/already exists/i);
  });

  it("creates with a derived slug", async () => {
    mocks.catFindUnique.mockResolvedValue(null);
    mocks.catCreate.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbCat(args.data),
    );
    const c = await createCategory("t1", { name: "Getting Started" });
    expect(c.slug).toBe("getting-started");
    expect(c.articleCount).toBe(0);
  });
});

describe("updateCategory / deleteCategory", () => {
  it("rejects update when not found", async () => {
    mocks.catFindFirst.mockResolvedValue(null);
    await expect(updateCategory("t1", "x", { name: "New" })).rejects.toThrow("not found");
  });

  it("rejects delete when not found", async () => {
    mocks.catFindFirst.mockResolvedValue(null);
    await expect(deleteCategory("t1", "x")).rejects.toThrow("not found");
  });
});
