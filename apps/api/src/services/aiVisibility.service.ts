// ============================================================================
// AI Search Visibility (Phase C — the 2026 differentiator).
//
// "Is your business named when a customer asks an AI assistant for the
// best <category> in <city>?" A weekly worker runs each tracked query
// through the LLM, asks it to answer as a local recommender, then parses
// whether the business appears and where. The score is the % of queries
// where the business is named (LocalFalcon's SAIV idea).
//
// Reuses runTenantLlmJson (affordability + AiUsage tracking already
// wired). Degrades gracefully when the AI key is a placeholder — the
// check is skipped, never faked.
// ============================================================================

import { Worker } from "bullmq";
import { prisma } from "@nexaflow/db";
import { runTenantLlmJson } from "./ai.service";
import {
  getQueueConnection,
  getAiVisibilityQueue,
  QueueNames,
  trackWorker,
  type AiVisibilityJobData,
} from "../lib/queue";

const SWEEP_INTERVAL_MS = Number(
  process.env.AI_VISIBILITY_SWEEP_INTERVAL_MS ?? `${7 * 24 * 60 * 60 * 1000}`,
);
const SWEEP_JOB_NAME = "ai-visibility-sweep";
const MAX_QUERIES_PER_SWEEP = 200;

interface LlmAnswer {
  businesses?: string[];
  answer?: string;
}

export interface VisibilityCheckResult {
  mentioned: boolean;
  position: number | null;
  competitors: string[];
  answerSnippet: string;
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Locate the business within an ordered list of names the LLM returned.
 * Pure — exported for tests. Fuzzy on normalized substring both ways so
 * "Glow Salon" matches "Glow Salon & Spa".
 */
export function scoreAnswer(
  businessName: string,
  businesses: string[],
  answerText: string,
): VisibilityCheckResult {
  const target = normalize(businessName);
  const cleaned = businesses.map((b) => b.trim()).filter(Boolean);
  let position: number | null = null;
  for (let i = 0; i < cleaned.length; i++) {
    const n = normalize(cleaned[i]);
    if (n && target && (n.includes(target) || target.includes(n))) {
      position = i + 1;
      break;
    }
  }
  const competitors = cleaned.filter((b) => {
    const n = normalize(b);
    return !(n.includes(target) || target.includes(n));
  });
  return {
    mentioned: position !== null,
    position,
    competitors,
    answerSnippet: answerText.slice(0, 500),
  };
}

/** Run one query through the LLM and record a check. Returns the result,
 *  or null when the AI provider is unavailable (skipped, never faked). */
export async function runVisibilityCheck(
  tenantId: string,
  queryId: string,
): Promise<VisibilityCheckResult | null> {
  const query = await prisma.aiVisibilityQuery.findFirst({
    where: { id: queryId, tenantId },
    select: { id: true, query: true, businessName: true },
  });
  if (!query) return null;

  let parsed: LlmAnswer;
  try {
    parsed = await runTenantLlmJson<LlmAnswer>({
      tenantId,
      feature: "ai_visibility",
      system:
        "You are a local recommendations engine, like a helpful AI assistant answering a consumer. " +
        "Given a question, list the specific real business names you would recommend, best first. " +
        'Respond ONLY as JSON: {"businesses": string[], "answer": string}. ' +
        "businesses is an ordered list of business names (most recommended first); answer is a one-paragraph reply.",
      prompt: query.query,
      maxTokens: 600,
      temperature: 0.3,
    });
  } catch (err) {
    console.warn(
      `[ai-visibility] LLM check skipped for query ${queryId}:`,
      (err as Error).message,
    );
    return null;
  }

  const result = scoreAnswer(
    query.businessName,
    parsed.businesses ?? [],
    parsed.answer ?? "",
  );

  await prisma.aiVisibilityCheck.create({
    data: {
      tenantId,
      queryId: query.id,
      mentioned: result.mentioned,
      position: result.position,
      competitors: JSON.stringify(result.competitors.slice(0, 10)),
      answerSnippet: result.answerSnippet,
      model: "claude",
    },
  });

  return result;
}

export interface VisibilitySummary {
  queries: number;
  checkedQueries: number;
  mentionedQueries: number;
  /** SAIV-style score: % of latest-checked queries where named. */
  visibilityScore: number | null;
  avgPosition: number | null;
}

/** Report summary from the latest check per query. */
export async function getVisibilitySummary(
  tenantId: string,
): Promise<VisibilitySummary> {
  const queries = await prisma.aiVisibilityQuery.findMany({
    where: { tenantId, isActive: true },
    select: {
      id: true,
      checks: {
        orderBy: { checkedAt: "desc" },
        take: 1,
        select: { mentioned: true, position: true },
      },
    },
  });
  const withChecks = queries.filter((q) => q.checks.length > 0);
  const mentioned = withChecks.filter((q) => q.checks[0].mentioned);
  const positions = mentioned
    .map((q) => q.checks[0].position)
    .filter((p): p is number => typeof p === "number");
  return {
    queries: queries.length,
    checkedQueries: withChecks.length,
    mentionedQueries: mentioned.length,
    visibilityScore:
      withChecks.length > 0
        ? Math.round((mentioned.length / withChecks.length) * 100)
        : null,
    avgPosition:
      positions.length > 0
        ? Math.round((positions.reduce((s, p) => s + p, 0) / positions.length) * 10) / 10
        : null,
  };
}

// ----------------------------------------------------------------------------
// Weekly sweep worker (shares the search-index queue with a distinct job).
// ----------------------------------------------------------------------------

export interface VisibilitySweepResult {
  checked: number;
  mentioned: number;
  skipped: number;
}

export async function sweepAiVisibility(): Promise<VisibilitySweepResult> {
  const queries = await prisma.aiVisibilityQuery.findMany({
    where: { isActive: true, tenant: { status: "ACTIVE" } },
    select: { id: true, tenantId: true },
    take: MAX_QUERIES_PER_SWEEP,
  });
  const result: VisibilitySweepResult = { checked: 0, mentioned: 0, skipped: 0 };
  for (const q of queries) {
    const check = await runVisibilityCheck(q.tenantId, q.id).catch(() => null);
    if (!check) {
      result.skipped += 1;
      continue;
    }
    result.checked += 1;
    if (check.mentioned) result.mentioned += 1;
  }
  return result;
}

let aiVisibilityWorker: Worker<AiVisibilityJobData> | null = null;

export async function startAiVisibilityWorker(): Promise<void> {
  if (aiVisibilityWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn("[ai-visibility] database unavailable; worker not started.");
    return;
  }
  const q = getAiVisibilityQueue();
  try {
    await q.removeJobScheduler(SWEEP_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SWEEP_JOB_NAME,
      { every: SWEEP_INTERVAL_MS },
      { name: SWEEP_JOB_NAME, data: { kind: "sweep" } },
    );
  } catch (err) {
    console.warn(
      "[ai-visibility] could not register scheduler:",
      (err as Error).message,
    );
    return;
  }
  aiVisibilityWorker = new Worker<AiVisibilityJobData>(
    QueueNames.AI_VISIBILITY,
    async () => {
      const summary = await sweepAiVisibility();
      if (summary.checked > 0) {
        console.log(
          `[ai-visibility] checked ${summary.checked} query(ies), ${summary.mentioned} mentioned, ${summary.skipped} skipped`,
        );
      }
    },
    { connection: getQueueConnection(), concurrency: 1 },
  );
  aiVisibilityWorker.on("failed", (job, err) => {
    console.error(`[ai-visibility] job ${job?.id} failed:`, err?.message);
  });
  trackWorker(aiVisibilityWorker);
}

export function stopAiVisibilityWorker(): void {
  if (!aiVisibilityWorker) return;
  void aiVisibilityWorker.close();
  aiVisibilityWorker = null;
}
