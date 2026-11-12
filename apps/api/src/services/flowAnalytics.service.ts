// Chat-Bot Sessions Analytics (reference parity): aggregate a bot's FlowRuns
// into the headline stats + daily interactions + most-reached steps. The DB
// query lives in the route; this is a pure reducer so it is unit-testable.

export interface FlowRunForSummary {
  status: string; // FlowRunStatus
  contactId: string | null;
  startedAt: Date;
  completedAt: Date | null;
  /** JSON array of trail entries: { nodeId, type?, at, ... }. */
  trail: string;
}

export interface FlowAnalyticsSummary {
  totalSessions: number;
  completed: number;
  /** Ended without completing (FAILED / ABORTED). */
  dropped: number;
  /** Still in progress (RUNNING / WAITING). */
  running: number;
  /** dropped / total, 0..1. */
  dropOffRate: number;
  uniqueUsers: number;
  avgDurationSec: number;
  dailyInteractions: Array<{ date: string; count: number }>;
  mostReachedSteps: Array<{ step: string; count: number }>;
  /** Per step id: sessions that reached it, and sessions that stopped there without completing. */
  stepStats: Record<string, { reached: number; stopped: number }>;
}

export function summarizeFlowRuns(runs: FlowRunForSummary[]): FlowAnalyticsSummary {
  const total = runs.length;
  let completed = 0;
  let running = 0;
  let dropped = 0;
  const users = new Set<string>();
  let durationSum = 0;
  let durationCount = 0;
  const byDay = new Map<string, number>();
  const bySteps = new Map<string, number>();
  const stepStats: Record<string, { reached: number; stopped: number }> = {};

  for (const run of runs) {
    if (run.status === "COMPLETED") completed += 1;
    else if (run.status === "RUNNING" || run.status === "WAITING") running += 1;
    else dropped += 1; // FAILED / ABORTED

    if (run.contactId) users.add(run.contactId);

    if (run.status === "COMPLETED" && run.completedAt) {
      durationSum += (run.completedAt.getTime() - run.startedAt.getTime()) / 1000;
      durationCount += 1;
    }

    const day = run.startedAt.toISOString().slice(0, 10);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);

    try {
      const trail = JSON.parse(run.trail) as Array<{ type?: string; nodeId?: string }>;
      const seen = new Set<string>();
      for (const step of trail) {
        const key = step.type || step.nodeId || "unknown";
        bySteps.set(key, (bySteps.get(key) ?? 0) + 1);
        if (step.nodeId && !seen.has(step.nodeId)) {
          seen.add(step.nodeId);
          (stepStats[step.nodeId] ??= { reached: 0, stopped: 0 }).reached += 1;
        }
      }
      const last = trail.at(-1)?.nodeId;
      if (last && run.status !== "COMPLETED" && stepStats[last]) stepStats[last].stopped += 1;
    } catch {
      // malformed trail — skip, don't fail the whole summary
    }
  }

  const dailyInteractions = [...byDay.entries()]
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));

  const mostReachedSteps = [...bySteps.entries()]
    .map(([step, count]) => ({ step, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  return {
    totalSessions: total,
    completed,
    dropped,
    running,
    dropOffRate: total ? dropped / total : 0,
    uniqueUsers: users.size,
    avgDurationSec: durationCount ? Math.round(durationSum / durationCount) : 0,
    dailyInteractions,
    mostReachedSteps,
    stepStats,
  };
}
