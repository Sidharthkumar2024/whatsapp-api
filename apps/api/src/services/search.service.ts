// ============================================================================
// Full-text search (T-112) — Elasticsearch-backed contact + message search
// with graceful Prisma fallback.
//
// Indexing strategy: a sweep worker (see startSearchIndexWorker) bulk-
// indexes rows updated since the last sweep every couple of minutes. That
// keeps every write path untouched (no fan-out of index hooks across
// dozens of call sites) at the cost of ~2 minutes of index lag — fine for
// a search box. When ES is down, searches fall back to the original
// Prisma `contains` behaviour, so search never breaks.
// ============================================================================

import { Worker } from "bullmq";
import { prisma } from "@nexaflow/db";
import { MessageDirection } from "@nexaflow/shared";
import {
  ES_INDICES,
  ensureIndices,
  esAvailable,
  esBulkIndex,
  esSearch,
} from "../lib/elasticsearch";
import {
  getQueueConnection,
  getSearchIndexQueue,
  QueueNames,
  trackWorker,
  type SearchIndexJobData,
} from "../lib/queue";

// ----------------------------------------------------------------------------
// Search
// ----------------------------------------------------------------------------

export interface ContactSearchHit {
  id: string;
  score: number;
}

/**
 * ES-backed contact search. Returns ranked contact ids (caller hydrates
 * from Prisma), or null when ES is unavailable — the caller then falls
 * back to Prisma `contains`.
 */
export async function searchContactIds(
  tenantId: string,
  q: string,
  limit = 50,
): Promise<ContactSearchHit[] | null> {
  if (!(await esAvailable())) return null;
  try {
    const result = await esSearch(ES_INDICES.contacts, {
      size: limit,
      query: {
        bool: {
          filter: [{ term: { tenantId } }],
          must: [
            {
              multi_match: {
                query: q,
                fields: ["name^2", "phoneNumber", "email"],
                type: "bool_prefix",
              },
            },
          ],
        },
      },
    });
    return result.hits.map((h) => ({ id: h._id, score: h._score }));
  } catch {
    return null;
  }
}

export interface MessageSearchHit {
  messageId: string;
  conversationId: string;
  contactId: string | null;
  content: string;
  createdAt: string;
  score: number;
}

/** ES-backed message search; null when ES is unavailable. */
export async function searchMessages(
  tenantId: string,
  q: string,
  limit = 25,
): Promise<MessageSearchHit[] | null> {
  if (!(await esAvailable())) return null;
  try {
    const result = await esSearch(ES_INDICES.messages, {
      size: limit,
      query: {
        bool: {
          filter: [{ term: { tenantId } }],
          must: [{ match: { content: { query: q, operator: "and" } } }],
        },
      },
      sort: [{ _score: "desc" }, { createdAt: "desc" }],
    });
    return result.hits.map((h) => ({
      messageId: h._id,
      conversationId: String(h._source.conversationId ?? ""),
      contactId: (h._source.contactId as string | null) ?? null,
      content: String(h._source.content ?? ""),
      createdAt: String(h._source.createdAt ?? ""),
      score: h._score,
    }));
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// Sweep indexer
// ----------------------------------------------------------------------------

const SWEEP_INTERVAL_MS = Number(
  process.env.SEARCH_INDEX_SWEEP_INTERVAL_MS ?? `${2 * 60 * 1000}`,
);
// Overlap window: rows updated slightly before the previous sweep are
// re-indexed too, so a crashed sweep can't permanently skip rows.
const OVERLAP_MS = 5 * 60 * 1000;
const BATCH = 1000;
const SWEEP_JOB_NAME = "search-index-sweep";

let lastSweepAt: Date | null = null;

export interface SearchIndexSweepResult {
  contactsIndexed: number;
  messagesIndexed: number;
  skipped: boolean;
}

/** One incremental indexing pass. Exported for tests + manual reindex. */
export async function sweepSearchIndex(args?: {
  /** Full reindex: ignore the incremental cutoff. */
  since?: Date | null;
}): Promise<SearchIndexSweepResult> {
  if (!(await esAvailable())) {
    return { contactsIndexed: 0, messagesIndexed: 0, skipped: true };
  }
  await ensureIndices();

  const since =
    args?.since !== undefined
      ? args.since
      : lastSweepAt
        ? new Date(lastSweepAt.getTime() - OVERLAP_MS)
        : null;
  const startedAt = new Date();

  const contacts = await prisma.contact.findMany({
    where: since ? { updatedAt: { gte: since } } : {},
    orderBy: { updatedAt: "desc" },
    take: BATCH,
    select: {
      id: true,
      tenantId: true,
      name: true,
      phoneNumber: true,
      email: true,
      tags: true,
      updatedAt: true,
    },
  });
  const contactsIndexed = await esBulkIndex(
    ES_INDICES.contacts,
    contacts.map((c) => ({
      id: c.id,
      tenantId: c.tenantId,
      name: c.name,
      phoneNumber: c.phoneNumber,
      email: c.email ?? "",
      tags: c.tags,
      updatedAt: c.updatedAt.toISOString(),
    })),
  );

  const messages = await prisma.message.findMany({
    where: since ? { updatedAt: { gte: since } } : {},
    orderBy: { updatedAt: "desc" },
    take: BATCH,
    select: {
      id: true,
      content: true,
      direction: true,
      createdAt: true,
      conversation: {
        select: { id: true, tenantId: true, contactId: true },
      },
    },
  });
  const messagesIndexed = await esBulkIndex(
    ES_INDICES.messages,
    messages.map((m) => ({
      id: m.id,
      tenantId: m.conversation.tenantId,
      conversationId: m.conversation.id,
      contactId: m.conversation.contactId,
      content: m.content.slice(0, 5000),
      direction: m.direction as MessageDirection,
      createdAt: m.createdAt.toISOString(),
    })),
  );

  lastSweepAt = startedAt;
  return { contactsIndexed, messagesIndexed, skipped: false };
}

let searchIndexWorker: Worker<SearchIndexJobData> | null = null;

export async function startSearchIndexWorker(): Promise<void> {
  if (searchIndexWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn("[search-index] database unavailable; worker not started.");
    return;
  }
  // Dedicated queue — sharing a queue between workers with different job
  // names makes BullMQ hand jobs to the wrong consumer, which silently
  // drops that scheduled run.
  const q = getSearchIndexQueue();
  try {
    await q.removeJobScheduler(SWEEP_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SWEEP_JOB_NAME,
      { every: SWEEP_INTERVAL_MS },
      { name: SWEEP_JOB_NAME, data: { kind: "sweep" } },
    );
  } catch (err) {
    console.warn(
      "[search-index] could not register scheduler:",
      (err as Error).message,
    );
    return;
  }
  searchIndexWorker = new Worker<SearchIndexJobData>(
    QueueNames.SEARCH_INDEX,
    async () => {
      try {
        const result = await sweepSearchIndex();
        if (!result.skipped && result.contactsIndexed + result.messagesIndexed > 0) {
          console.log(
            `[search-index] indexed ${result.contactsIndexed} contact(s), ${result.messagesIndexed} message(s)`,
          );
        }
      } catch (err) {
        console.warn("[search-index] sweep failed:", (err as Error).message);
      }
    },
    { connection: getQueueConnection(), concurrency: 1 },
  );
  searchIndexWorker.on("failed", (job, err) => {
    console.error(`[search-index] job ${job?.id} failed:`, err?.message);
  });
  trackWorker(searchIndexWorker);
}

export function stopSearchIndexWorker(): void {
  if (!searchIndexWorker) return;
  void searchIndexWorker.close();
  searchIndexWorker = null;
}
