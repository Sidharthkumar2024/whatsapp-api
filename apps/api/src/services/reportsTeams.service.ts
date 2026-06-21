import { prisma } from "@nexaflow/db";
import { roundAvgSeconds } from "./reportsConversations.service";

// =====================================================================
// Reports → Team. Per-team conversation volume + responsiveness over a
// window. One team has few rows in practice, so we count/aggregate per
// team (reusing the validated count/aggregate constructs) rather than a
// groupBy. Mirrors the Conversations report's metrics, grouped by team.
// =====================================================================

export interface TeamReportRow {
  teamId: string;
  teamName: string;
  conversations: number;
  avgFirstResponseSeconds: number | null;
  resolutionCount: number;
}

export async function getTeamReport(tenantId: string, since: Date): Promise<TeamReportRow[]> {
  const teams = await prisma.team.findMany({
    where: { tenantId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const inWindow = { gte: since };
  const rows = await Promise.all(
    teams.map(async (t) => {
      const [conversations, frt, resolutionCount] = await Promise.all([
        prisma.conversation.count({
          where: { tenantId, teamId: t.id, createdAt: inWindow },
        }),
        prisma.conversation.aggregate({
          _avg: { firstResponseSeconds: true },
          where: {
            tenantId,
            teamId: t.id,
            firstResponseSeconds: { not: null },
            createdAt: inWindow,
          },
        }),
        prisma.conversation.count({
          where: { tenantId, teamId: t.id, isActive: false, updatedAt: inWindow },
        }),
      ]);
      return {
        teamId: t.id,
        teamName: t.name,
        conversations,
        avgFirstResponseSeconds: roundAvgSeconds(frt._avg.firstResponseSeconds),
        resolutionCount,
      };
    }),
  );
  return rows.sort((a, b) => b.conversations - a.conversations);
}
