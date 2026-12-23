// ============================================================================
// Agent Performance metrics (PRD-v2 §7 — Manager performance dashboard)
//
// Pure-server aggregator over what the schema already tracks:
//   - Conversation.isActive           → open count per agent
//   - Conversation.agentId / createdAt → "handled in window"
//   - Conversation.firstResponseSeconds → avg first-response time
//   - Conversation.slaBreachedAt      → SLA breaches in window
//
// Two-layer design: `summarizeAgentRows` is pure (rows in → metrics out)
// so unit tests can pin the math without touching Prisma. The DB layer
// fetches everything in 2 groupBy + 1 user query, no N+1.
// ============================================================================

import { prismaRead } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

export interface AgentPerformanceRow {
  agentId: string;
  agentName: string;
  agentEmail: string;
  openConversationCount: number;
  /** Conversations created in the window where this agent was assigned. */
  handledInWindow: number;
  /** Whole seconds; null when no first-response sample in the window. */
  avgFirstResponseSeconds: number | null;
  /** Conversations whose SLA tripped in the window. */
  slaBreachedCount: number;
}

export interface AgentPerformanceSummary {
  windowDays: number;
  windowStartIso: string;
  totalActiveAgents: number;
  totalOpenConversations: number;
  totalHandledInWindow: number;
  totalSlaBreaches: number;
  rows: AgentPerformanceRow[];
}

export interface AgentSelfPerformanceSummary {
  windowDays: number;
  windowStartIso: string;
  openConversations: number;
  handledInWindow: number;
  resolvedInWindow: number;
  avgFirstResponseSeconds: number | null;
  slaBreaches: number;
  csatAverage: number | null;
  csatResponses: number;
  appointmentsToday: number;
  upcomingAppointments: number;
}

interface AgentInput {
  id: string;
  name: string;
  email: string;
}

interface ConversationStat {
  agentId: string;
  openConversationCount: number;
  handledInWindow: number;
  firstResponseSecondsSum: number;
  firstResponseSamples: number;
  slaBreachedCount: number;
}

/**
 * Pure summarizer — exported for unit tests.
 *
 * Takes:
 *   - `agents`: the active AGENT pool to enumerate (even when the agent
 *     has zero conversations, they still appear with zeroed metrics so
 *     the dashboard reflects the full team).
 *   - `statsByAgentId`: per-agent counters precomputed from raw rows.
 *
 * Returns rows sorted by (-handledInWindow, agentName) — busiest first,
 * stable alphabetical tiebreak.
 */
export function summarizeAgentRows(
  agents: AgentInput[],
  statsByAgentId: Map<string, ConversationStat>,
): AgentPerformanceRow[] {
  const rows: AgentPerformanceRow[] = agents.map((a) => {
    const stat = statsByAgentId.get(a.id);
    const samples = stat?.firstResponseSamples ?? 0;
    const sum = stat?.firstResponseSecondsSum ?? 0;
    return {
      agentId: a.id,
      agentName: a.name,
      agentEmail: a.email,
      openConversationCount: stat?.openConversationCount ?? 0,
      handledInWindow: stat?.handledInWindow ?? 0,
      avgFirstResponseSeconds: samples > 0 ? Math.round(sum / samples) : null,
      slaBreachedCount: stat?.slaBreachedCount ?? 0,
    };
  });
  rows.sort((a, b) => {
    if (b.handledInWindow !== a.handledInWindow) {
      return b.handledInWindow - a.handledInWindow;
    }
    return a.agentName.localeCompare(b.agentName);
  });
  return rows;
}

/**
 * Resolves the request window. Clamps to [1, 90] days; defaults to 14.
 * Returns the JS Date marking the start of the window (now - days).
 */
export function resolveWindow(rawDays: unknown): {
  windowDays: number;
  windowStart: Date;
} {
  const parsed =
    typeof rawDays === "number"
      ? rawDays
      : typeof rawDays === "string"
        ? Number.parseInt(rawDays, 10)
        : NaN;
  const days = Number.isFinite(parsed)
    ? Math.min(90, Math.max(1, Math.trunc(parsed)))
    : 14;
  const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return { windowDays: days, windowStart: start };
}

/**
 * Loads per-agent metrics for the given tenant.
 *
 * Three DB calls (active agents + 2 conversation groupBy) — none scale
 * with the number of agents, so this is cheap to call from a dashboard
 * polling endpoint.
 */
export async function getAgentPerformance(args: {
  tenantId: string;
  sinceDays?: number;
}): Promise<AgentPerformanceSummary> {
  const { windowDays, windowStart } = resolveWindow(args.sinceDays);

  const agents = await prismaRead.user.findMany({
    // Team leads answer chats too, so their work belongs in the report.
    where: { tenantId: args.tenantId, role: { in: ["AGENT", "TEAM_LEAD"] }, status: "ACTIVE" },
    select: { id: true, name: true, email: true },
  });
  const agentIds = agents.map((a) => a.id);

  if (agentIds.length === 0) {
    return {
      windowDays,
      windowStartIso: windowStart.toISOString(),
      totalActiveAgents: 0,
      totalOpenConversations: 0,
      totalHandledInWindow: 0,
      totalSlaBreaches: 0,
      rows: [],
    };
  }

  // Per-agent open conversations (unbounded by window — "open right now").
  const openGrouped = await prismaRead.conversation.groupBy({
    by: ["agentId"],
    where: {
      tenantId: args.tenantId,
      isActive: true,
      agentId: { in: agentIds },
    },
    _count: { _all: true },
  });

  // Per-agent in-window stats: count + first-response aggregate +
  // SLA-breach count. One pass through the window's conversations.
  const windowedRows = await prismaRead.conversation.findMany({
    where: {
      tenantId: args.tenantId,
      agentId: { in: agentIds },
      createdAt: { gte: windowStart },
    },
    select: {
      agentId: true,
      firstResponseSeconds: true,
      slaBreachedAt: true,
    },
  });

  const stats = new Map<string, ConversationStat>();
  function bumpFor(agentId: string): ConversationStat {
    const existing = stats.get(agentId);
    if (existing) return existing;
    const row: ConversationStat = {
      agentId,
      openConversationCount: 0,
      handledInWindow: 0,
      firstResponseSecondsSum: 0,
      firstResponseSamples: 0,
      slaBreachedCount: 0,
    };
    stats.set(agentId, row);
    return row;
  }

  for (const g of openGrouped) {
    if (!g.agentId) continue;
    bumpFor(g.agentId).openConversationCount = g._count._all;
  }

  for (const row of windowedRows) {
    if (!row.agentId) continue;
    const entry = bumpFor(row.agentId);
    entry.handledInWindow += 1;
    if (typeof row.firstResponseSeconds === "number") {
      entry.firstResponseSecondsSum += row.firstResponseSeconds;
      entry.firstResponseSamples += 1;
    }
    if (row.slaBreachedAt !== null) {
      entry.slaBreachedCount += 1;
    }
  }

  const rows = summarizeAgentRows(agents, stats);

  return {
    windowDays,
    windowStartIso: windowStart.toISOString(),
    totalActiveAgents: agents.length,
    totalOpenConversations: rows.reduce(
      (acc, r) => acc + r.openConversationCount,
      0,
    ),
    totalHandledInWindow: rows.reduce((acc, r) => acc + r.handledInWindow, 0),
    totalSlaBreaches: rows.reduce((acc, r) => acc + r.slaBreachedCount, 0),
    rows,
  };
}

/** Personal metrics only; every query is pinned to the authenticated user. */
export async function getAgentSelfPerformance(args: {
  tenantId: string;
  userId: string;
  sinceDays?: number;
}): Promise<AgentSelfPerformanceSummary> {
  const { windowDays, windowStart } = resolveWindow(args.sinceDays);
  const user = await prismaRead.user.findFirst({
    where: {
      id: args.userId,
      tenantId: args.tenantId,
      status: "ACTIVE",
      role: { in: ["AGENT", "TEAM_LEAD"] },
    },
    select: { id: true, name: true },
  });
  if (!user) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Agent profile not found.");
  }

  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(todayStart);
  todayEnd.setDate(todayEnd.getDate() + 1);
  const upcomingEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const [
    openConversations,
    windowRows,
    csatRows,
    appointmentsToday,
    upcomingAppointments,
  ] = await Promise.all([
    prismaRead.conversation.count({
      where: { tenantId: args.tenantId, agentId: user.id, isActive: true },
    }),
    prismaRead.conversation.findMany({
      where: {
        tenantId: args.tenantId,
        agentId: user.id,
        OR: [
          { createdAt: { gte: windowStart } },
          { updatedAt: { gte: windowStart } },
        ],
      },
      select: {
        isActive: true,
        createdAt: true,
        updatedAt: true,
        firstResponseSeconds: true,
        slaBreachedAt: true,
      },
    }),
    prismaRead.csatResponse.findMany({
      where: {
        tenantId: args.tenantId,
        createdAt: { gte: windowStart },
        OR: [{ agentId: user.id }, { agentId: null, agentName: user.name }],
      },
      select: { rating: true },
    }),
    prismaRead.appointment.count({
      where: {
        tenantId: args.tenantId,
        assignedAgentId: user.id,
        scheduledAt: { gte: todayStart, lt: todayEnd },
        status: { in: ["PENDING", "CONFIRMED"] },
      },
    }),
    prismaRead.appointment.count({
      where: {
        tenantId: args.tenantId,
        assignedAgentId: user.id,
        scheduledAt: { gte: now, lte: upcomingEnd },
        status: { in: ["PENDING", "CONFIRMED"] },
      },
    }),
  ]);

  const responseSamples = windowRows.flatMap((row) =>
    typeof row.firstResponseSeconds === "number"
      ? [row.firstResponseSeconds]
      : [],
  );
  const csatAverage = csatRows.length
    ? Math.round(
        (csatRows.reduce((sum, row) => sum + row.rating, 0) / csatRows.length) *
          10,
      ) / 10
    : null;

  return {
    windowDays,
    windowStartIso: windowStart.toISOString(),
    openConversations,
    handledInWindow: windowRows.filter((row) => row.createdAt >= windowStart)
      .length,
    resolvedInWindow: windowRows.filter(
      (row) => !row.isActive && row.updatedAt >= windowStart,
    ).length,
    avgFirstResponseSeconds: responseSamples.length
      ? Math.round(
          responseSamples.reduce((sum, seconds) => sum + seconds, 0) /
            responseSamples.length,
        )
      : null,
    slaBreaches: windowRows.filter((row) => row.slaBreachedAt !== null).length,
    csatAverage,
    csatResponses: csatRows.length,
    appointmentsToday,
    upcomingAppointments,
  };
}
