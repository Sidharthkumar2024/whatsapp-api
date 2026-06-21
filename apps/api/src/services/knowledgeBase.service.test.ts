import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  count: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  $transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    knowledgeBaseEntry: {
      count: mocks.count,
      findMany: mocks.findMany,
      findFirst: mocks.findFirst,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
    },
    $transaction: mocks.$transaction,
  },
}));

import {
  buildEmbeddingInput,
  hashEmbeddingInput,
} from "./knowledgeBaseEmbedding.service";
import { createEntry, listEntries, toPublic } from "./knowledgeBase.service";

function dbEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: "kb_1",
    tenantId: "t1",
    title: "Opening hours",
    content: "We are open 9 to 5, Monday to Friday.",
    summary: null,
    category: "FAQ",
    tags: [],
    source: null,
    sourceUrl: null,
    status: "DRAFT",
    publishedAt: null,
    archivedAt: null,
    embeddingVector: [],
    embeddingModel: null,
    embeddingTextHash: null,
    lastEmbeddedAt: null,
    embeddingError: null,
    createdAt: new Date("2026-06-01T00:00:00.000Z"),
    updatedAt: new Date("2026-06-02T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("toPublic", () => {
  it("maps fields and serializes dates to ISO strings", () => {
    const pub = toPublic(dbEntry() as never);
    expect(pub.id).toBe("kb_1");
    expect(pub.createdAt).toBe("2026-06-01T00:00:00.000Z");
    expect(pub.updatedAt).toBe("2026-06-02T00:00:00.000Z");
    expect(pub.embeddingVectorLength).toBe(0);
  });

  it("flags needsEmbedding when there is no vector", () => {
    expect(toPublic(dbEntry() as never).needsEmbedding).toBe(true);
  });

  it("clears needsEmbedding once embedded with a matching hash", () => {
    const entry = dbEntry({
      embeddingVector: [0.1, 0.2, 0.3],
      embeddingModel: "text-embedding-3-small",
      lastEmbeddedAt: new Date("2026-06-02T00:00:00.000Z"),
    });
    entry.embeddingTextHash = hashEmbeddingInput(buildEmbeddingInput(entry as never));
    expect(toPublic(entry as never).needsEmbedding).toBe(false);
  });
});

describe("createEntry", () => {
  it("requires a non-empty title", async () => {
    await expect(createEntry("t1", { content: "body only" })).rejects.toThrow(/title/i);
  });

  it("normalizes tags (lowercase, dedupe, drop non-strings) and defaults to DRAFT", async () => {
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbEntry(args.data),
    );
    const pub = await createEntry("t1", {
      title: "Hi",
      content: "Body",
      tags: ["  SALES ", "sales", "Support", 42],
    });
    expect(pub.status).toBe("DRAFT");
    expect(pub.tags).toEqual(["sales", "support"]);
  });

  it("publishes when publish=true and rejects an invalid category", async () => {
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) =>
      dbEntry(args.data),
    );
    const pub = await createEntry("t1", { title: "Hi", content: "B", publish: true });
    expect(pub.status).toBe("PUBLISHED");
    await expect(
      createEntry("t1", { title: "Hi", content: "B", category: "NONSENSE" }),
    ).rejects.toThrow(/category/i);
  });
});

describe("listEntries", () => {
  it("clamps page size to 100, floors page to 1, and returns pagination", async () => {
    mocks.$transaction.mockResolvedValue([1, [dbEntry()]]);
    const res = await listEntries("t1", { limit: 9999, page: 0 });
    expect(res.pagination.limit).toBe(100);
    expect(res.pagination.page).toBe(1);
    expect(res.pagination.total).toBe(1);
    expect(res.entries).toHaveLength(1);
  });
});
