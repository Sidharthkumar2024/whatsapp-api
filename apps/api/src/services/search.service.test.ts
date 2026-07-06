// T-112: search service — ES-backed search with fallback signaling and
// the incremental sweep indexer.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  esAvailable: vi.fn(),
  esSearch: vi.fn(),
  esBulkIndex: vi.fn(),
  ensureIndices: vi.fn(),
  contactFindMany: vi.fn(),
  messageFindMany: vi.fn(),
}));

vi.mock("../lib/elasticsearch", () => ({
  ES_INDICES: { contacts: "nexaflow-contacts", messages: "nexaflow-messages" },
  esAvailable: mocks.esAvailable,
  esSearch: mocks.esSearch,
  esBulkIndex: mocks.esBulkIndex,
  ensureIndices: mocks.ensureIndices,
  markEsDown: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({
  prisma: {
    contact: { findMany: mocks.contactFindMany },
    message: { findMany: mocks.messageFindMany },
    $queryRaw: vi.fn(),
  },
}));
vi.mock("../lib/queue", () => ({
  getQueueConnection: vi.fn(),
  getSearchIndexQueue: vi.fn(),
  QueueNames: { SEARCH_INDEX: "search-index" },
  trackWorker: vi.fn(),
}));

import {
  searchContactIds,
  searchMessages,
  sweepSearchIndex,
} from "./search.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.esAvailable.mockResolvedValue(true);
  mocks.ensureIndices.mockResolvedValue(undefined);
  mocks.esBulkIndex.mockImplementation((_i: string, docs: unknown[]) =>
    Promise.resolve(docs.length),
  );
  mocks.contactFindMany.mockResolvedValue([]);
  mocks.messageFindMany.mockResolvedValue([]);
});

describe("searchContactIds", () => {
  it("returns ranked ids with a tenant filter in the query", async () => {
    mocks.esSearch.mockResolvedValue({
      hits: [
        { _id: "c1", _score: 3.2, _source: {} },
        { _id: "c2", _score: 1.1, _source: {} },
      ],
      total: 2,
    });

    const hits = await searchContactIds("t1", "asha");

    expect(hits).toEqual([
      { id: "c1", score: 3.2 },
      { id: "c2", score: 1.1 },
    ]);
    const query = mocks.esSearch.mock.calls[0][1];
    expect(JSON.stringify(query)).toContain('"tenantId":"t1"');
  });

  it("returns null when ES is unavailable (caller falls back)", async () => {
    mocks.esAvailable.mockResolvedValue(false);
    expect(await searchContactIds("t1", "asha")).toBeNull();
    expect(mocks.esSearch).not.toHaveBeenCalled();
  });

  it("returns null when the ES query throws", async () => {
    mocks.esSearch.mockRejectedValue(new Error("index_not_found"));
    expect(await searchContactIds("t1", "asha")).toBeNull();
  });
});

describe("searchMessages", () => {
  it("maps hits to snippets with conversation pointers", async () => {
    mocks.esSearch.mockResolvedValue({
      hits: [
        {
          _id: "m1",
          _score: 2,
          _source: {
            conversationId: "conv-1",
            contactId: "c-1",
            content: "price list please",
            createdAt: "2026-07-01T00:00:00Z",
          },
        },
      ],
      total: 1,
    });

    const hits = await searchMessages("t1", "price");
    expect(hits).toEqual([
      {
        messageId: "m1",
        conversationId: "conv-1",
        contactId: "c-1",
        content: "price list please",
        createdAt: "2026-07-01T00:00:00Z",
        score: 2,
      },
    ]);
  });
});

describe("sweepSearchIndex", () => {
  it("skips entirely when ES is down", async () => {
    mocks.esAvailable.mockResolvedValue(false);
    const result = await sweepSearchIndex();
    expect(result.skipped).toBe(true);
    expect(mocks.contactFindMany).not.toHaveBeenCalled();
  });

  it("bulk-indexes contacts and messages with tenant scoping", async () => {
    mocks.contactFindMany.mockResolvedValue([
      {
        id: "c1",
        tenantId: "t1",
        name: "Asha",
        phoneNumber: "+911111111111",
        email: null,
        tags: ["vip"],
        updatedAt: new Date("2026-07-01T00:00:00Z"),
      },
    ]);
    mocks.messageFindMany.mockResolvedValue([
      {
        id: "m1",
        content: "hello",
        direction: "INBOUND",
        createdAt: new Date("2026-07-01T00:00:00Z"),
        conversation: { id: "conv-1", tenantId: "t1", contactId: "c1" },
      },
    ]);

    const result = await sweepSearchIndex({ since: null });

    expect(result).toEqual({ contactsIndexed: 1, messagesIndexed: 1, skipped: false });
    const contactDocs = mocks.esBulkIndex.mock.calls[0][1];
    expect(contactDocs[0]).toMatchObject({ id: "c1", tenantId: "t1", name: "Asha" });
    const messageDocs = mocks.esBulkIndex.mock.calls[1][1];
    expect(messageDocs[0]).toMatchObject({
      id: "m1",
      tenantId: "t1",
      conversationId: "conv-1",
      content: "hello",
    });
  });
});
