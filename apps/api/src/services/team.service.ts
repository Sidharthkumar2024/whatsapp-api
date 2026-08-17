import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// Teams (Settings → Teams). Organise agents into groups; conversations
// can be assigned to a team. A user has one primary team in the current
// schema (`User.assignedTeamId`), while a team can contain many users.
// toTeamPublic is pure + unit-tested; the rest is tenant-scoped Prisma.
// =====================================================================

export interface TeamPublic {
  id: string;
  name: string;
  description: string | null;
  allowAutoAssign: boolean;
  agentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface TeamRow {
  id: string;
  name: string;
  description: string | null;
  allowAutoAssign: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Pure: project a team row + agent count to the public shape. */
export function toTeamPublic(team: TeamRow, agentCount: number): TeamPublic {
  return {
    id: team.id,
    name: team.name,
    description: team.description,
    allowAutoAssign: team.allowAutoAssign,
    agentCount,
    createdAt: team.createdAt.toISOString(),
    updatedAt: team.updatedAt.toISOString(),
  };
}

export interface CreateTeamInput {
  name: string;
  description?: string | null;
  allowAutoAssign?: boolean;
}

export async function createTeam(
  tenantId: string,
  input: CreateTeamInput,
): Promise<TeamPublic> {
  const team = await prisma.team.create({
    data: {
      tenantId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      allowAutoAssign: input.allowAutoAssign ?? true,
    },
  });
  return toTeamPublic(team, 0);
}

export async function listTeams(tenantId: string): Promise<TeamPublic[]> {
  const rows = await prisma.team.findMany({
    where: { tenantId },
    orderBy: { name: "asc" },
    include: { _count: { select: { agents: true } } },
  });
  return rows.map((r) => toTeamPublic(r, r._count.agents));
}

async function findScoped(tenantId: string, id: string): Promise<TeamRow> {
  const team = await prisma.team.findFirst({ where: { id, tenantId } });
  if (!team) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Team not found.");
  }
  return team;
}

export async function getTeam(
  tenantId: string,
  id: string,
): Promise<TeamPublic & { members: TeamMember[] }> {
  const team = await prisma.team.findFirst({
    where: { id, tenantId },
    include: {
      agents: { select: { id: true, name: true, email: true, role: true } },
    },
  });
  if (!team) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Team not found.");
  }
  return {
    ...toTeamPublic(team, team.agents.length),
    members: team.agents.map((a) => ({
      id: a.id,
      name: a.name,
      email: a.email,
      role: a.role,
    })),
  };
}

export interface UpdateTeamInput {
  name?: string;
  description?: string | null;
  allowAutoAssign?: boolean;
}

export async function updateTeam(
  tenantId: string,
  id: string,
  input: UpdateTeamInput,
): Promise<TeamPublic> {
  await findScoped(tenantId, id);
  const data: Prisma.TeamUpdateInput = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.allowAutoAssign !== undefined) data.allowAutoAssign = input.allowAutoAssign;
  const team = await prisma.team.update({
    where: { id },
    data,
    include: { _count: { select: { agents: true } } },
  });
  return toTeamPublic(team, team._count.agents);
}

export async function deleteTeam(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.team.delete({ where: { id } });
}

/** Replace a team's agent membership with the given set (tenant-validated). */
export async function setTeamAgents(
  tenantId: string,
  id: string,
  agentIds: string[],
): Promise<TeamPublic & { members: TeamMember[] }> {
  await findScoped(tenantId, id);
  const ids = [...new Set(agentIds)];
  if (ids.length > 0) {
    const valid = await prisma.user.count({
      where: {
        id: { in: ids },
        tenantId,
        role: { in: ["AGENT", "TEAM_LEAD"] },
        status: { in: ["ACTIVE", "PENDING_EMAIL_VERIFICATION"] },
      },
    });
    if (valid !== ids.length) {
      throw new ApiError(
        ErrorCodes.BAD_REQUEST,
        400,
        "One or more agents do not belong to this account.",
      );
    }
  }
  await prisma.team.update({
    where: { id },
    data: { agents: { set: ids.map((agentId) => ({ id: agentId })) } },
  });
  return getTeam(tenantId, id);
}

/** Tenant users that can be added to a team. */
export async function listAssignableAgents(tenantId: string): Promise<TeamMember[]> {
  const users = await prisma.user.findMany({
    where: {
      tenantId,
      role: { in: ["AGENT", "TEAM_LEAD"] },
      status: { in: ["ACTIVE", "PENDING_EMAIL_VERIFICATION"] },
    },
    orderBy: { name: "asc" },
    select: { id: true, name: true, email: true, role: true },
  });
  return users.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role }));
}
