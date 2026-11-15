import crypto from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";
import { getZonedDayMinute, isValidTimezone } from "./businessHours.service";
import { canReadConversationAsMember } from "./conversationAccess";

export type AgentAvailability = "AVAILABLE" | "BUSY" | "OFFLINE";

export interface AgentWeeklyShift {
  id: string;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  enabled: boolean;
}

export interface AgentTimeOff {
  id: string;
  startsAt: string;
  endsAt: string;
  reason: string;
}

export interface AgentWorkforceConfig {
  availability: AgentAvailability;
  acceptsNewAssignments: boolean;
  maxOpenConversations: number;
  timezone: string;
  livePresenceEnabled: boolean;
  weeklyShifts: AgentWeeklyShift[];
  timeOff: AgentTimeOff[];
}

export type WorkforceIneligibleReason =
  | "USER_INACTIVE"
  | "NOT_ACCEPTING"
  | "UNAVAILABLE"
  | "HEARTBEAT_STALE"
  | "OUTSIDE_SHIFT"
  | "TIME_OFF"
  | "AT_CAPACITY";

export interface WorkforceEligibility {
  eligible: boolean;
  reasons: WorkforceIneligibleReason[];
  onShift: boolean;
  onTimeOff: boolean;
  remainingCapacity: number;
}

export interface AgentWorkforceMember {
  id: string;
  name: string;
  email: string;
  role: "AGENT" | "TEAM_LEAD";
  status: string;
  assignedTeam: { id: string; name: string } | null;
  config: AgentWorkforceConfig;
  configured: boolean;
  liveOnline: boolean;
  openConversationCount: number;
  eligibility: WorkforceEligibility;
}

export interface AgentDirectoryMember {
  id: string;
  name: string;
  email: string;
  role: "AGENT" | "TEAM_LEAD";
  assignedTeam: { id: string; name: string } | null;
  availability: AgentAvailability;
  liveOnline: boolean;
  eligibleForRouting: boolean;
  openConversationCount: number;
}

export interface UpdateAgentWorkforceInput {
  availability?: AgentAvailability;
  acceptsNewAssignments?: boolean;
  maxOpenConversations?: number;
  timezone?: string;
  livePresenceEnabled?: boolean;
  weeklyShifts?: Array<Omit<AgentWeeklyShift, "id"> & { id?: string }>;
  timeOff?: Array<Omit<AgentTimeOff, "id"> & { id?: string }>;
}

export interface RoutingCandidate {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
  openConversationCount: number;
  maxOpenConversations: number;
}

const DEFAULT_AGENT_CAPACITY = 10;
const MAX_AGENT_CAPACITY = 100;
const DEFAULT_TIMEZONE = "UTC";
const parsedPresenceTtl = Number(process.env.AGENT_PRESENCE_TTL_SECONDS ?? 120);
export const AGENT_PRESENCE_TTL_SECONDS = Number.isFinite(parsedPresenceTtl)
  ? Math.min(600, Math.max(30, Math.trunc(parsedPresenceTtl)))
  : 120;

const DEFAULT_CONFIG: AgentWorkforceConfig = {
  availability: "AVAILABLE",
  acceptsNewAssignments: true,
  maxOpenConversations: DEFAULT_AGENT_CAPACITY,
  timezone: DEFAULT_TIMEZONE,
  livePresenceEnabled: false,
  weeklyShifts: [],
  timeOff: [],
};

function canManageWorkforceMember(
  actorRole: UserRole,
  targetRole: UserRole,
): boolean {
  return (
    actorRole === UserRole.BUSINESS_ADMIN ||
    (actorRole === UserRole.TEAM_LEAD && targetRole === UserRole.AGENT)
  );
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function boundedInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.trunc(value)))
    : fallback;
}

function normalizeAvailability(value: unknown): AgentAvailability {
  return value === "BUSY" || value === "OFFLINE" ? value : "AVAILABLE";
}

function normalizeShifts(value: unknown): AgentWeeklyShift[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw, index) => {
    const row = asRecord(raw);
    const dayOfWeek = boundedInt(row.dayOfWeek, -1, 0, 6);
    const startMinute = boundedInt(row.startMinute, -1, 0, 1439);
    const endMinute = boundedInt(row.endMinute, -1, 1, 1440);
    if (dayOfWeek < 0 || startMinute < 0 || endMinute <= startMinute) return [];
    return [
      {
        id:
          typeof row.id === "string" && row.id
            ? row.id.slice(0, 80)
            : `shift-${index}`,
        dayOfWeek,
        startMinute,
        endMinute,
        enabled: row.enabled !== false,
      },
    ];
  });
}

function normalizeTimeOff(value: unknown): AgentTimeOff[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw, index) => {
    const row = asRecord(raw);
    const startsAt = typeof row.startsAt === "string" ? row.startsAt : "";
    const endsAt = typeof row.endsAt === "string" ? row.endsAt : "";
    const startMs = Date.parse(startsAt);
    const endMs = Date.parse(endsAt);
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      endMs <= startMs
    )
      return [];
    return [
      {
        id:
          typeof row.id === "string" && row.id
            ? row.id.slice(0, 80)
            : `leave-${index}`,
        startsAt: new Date(startMs).toISOString(),
        endsAt: new Date(endMs).toISOString(),
        reason:
          typeof row.reason === "string" ? row.reason.trim().slice(0, 200) : "",
      },
    ];
  });
}

/** Defensive parser for the JSON config; malformed fields fall back safely. */
export function normalizeAgentWorkforceConfig(
  raw: unknown,
): AgentWorkforceConfig {
  const row = asRecord(raw);
  const requestedTimezone =
    typeof row.timezone === "string" ? row.timezone.trim() : DEFAULT_TIMEZONE;
  return {
    availability: normalizeAvailability(row.availability),
    acceptsNewAssignments:
      typeof row.acceptsNewAssignments === "boolean"
        ? row.acceptsNewAssignments
        : DEFAULT_CONFIG.acceptsNewAssignments,
    maxOpenConversations: boundedInt(
      row.maxOpenConversations,
      DEFAULT_AGENT_CAPACITY,
      1,
      MAX_AGENT_CAPACITY,
    ),
    timezone: isValidTimezone(requestedTimezone)
      ? requestedTimezone
      : DEFAULT_TIMEZONE,
    livePresenceEnabled: row.livePresenceEnabled === true,
    weeklyShifts: normalizeShifts(row.weeklyShifts),
    timeOff: normalizeTimeOff(row.timeOff),
  };
}

function withStableIds(
  input: UpdateAgentWorkforceInput,
): UpdateAgentWorkforceInput {
  return {
    ...input,
    weeklyShifts: input.weeklyShifts?.map((shift) => ({
      ...shift,
      id: shift.id || crypto.randomUUID(),
    })),
    timeOff: input.timeOff?.map((leave) => ({
      ...leave,
      id: leave.id || crypto.randomUUID(),
    })),
  };
}

export function mergeAgentWorkforceConfig(
  current: AgentWorkforceConfig,
  rawPatch: UpdateAgentWorkforceInput,
): AgentWorkforceConfig {
  const patch = withStableIds(rawPatch);
  return normalizeAgentWorkforceConfig({
    ...current,
    ...patch,
    weeklyShifts: patch.weeklyShifts ?? current.weeklyShifts,
    timeOff: patch.timeOff ?? current.timeOff,
  });
}

export function isWithinAgentShift(
  config: AgentWorkforceConfig,
  now: Date,
): boolean {
  const shifts = config.weeklyShifts.filter((shift) => shift.enabled);
  if (shifts.length === 0) return true;
  const zoned = getZonedDayMinute(config.timezone, now);
  if (!zoned) return false;
  return shifts.some(
    (shift) =>
      shift.dayOfWeek === zoned.dayIndex &&
      zoned.minutes >= shift.startMinute &&
      zoned.minutes < shift.endMinute,
  );
}

export function isAgentOnTimeOff(
  config: AgentWorkforceConfig,
  now: Date,
): boolean {
  const instant = now.getTime();
  return config.timeOff.some(
    (leave) =>
      Date.parse(leave.startsAt) <= instant &&
      instant < Date.parse(leave.endsAt),
  );
}

export function evaluateWorkforceEligibility(args: {
  config: AgentWorkforceConfig;
  liveOnline: boolean;
  openConversationCount: number;
  userActive?: boolean;
  now?: Date;
}): WorkforceEligibility {
  const now = args.now ?? new Date();
  const onShift = isWithinAgentShift(args.config, now);
  const onTimeOff = isAgentOnTimeOff(args.config, now);
  const remainingCapacity = Math.max(
    0,
    args.config.maxOpenConversations - args.openConversationCount,
  );
  const reasons: WorkforceIneligibleReason[] = [];
  if (args.userActive === false) reasons.push("USER_INACTIVE");
  if (!args.config.acceptsNewAssignments) reasons.push("NOT_ACCEPTING");
  if (args.config.availability !== "AVAILABLE") reasons.push("UNAVAILABLE");
  if (args.config.livePresenceEnabled && !args.liveOnline)
    reasons.push("HEARTBEAT_STALE");
  if (!onShift) reasons.push("OUTSIDE_SHIFT");
  if (onTimeOff) reasons.push("TIME_OFF");
  if (remainingCapacity === 0) reasons.push("AT_CAPACITY");
  return {
    eligible: reasons.length === 0,
    reasons,
    onShift,
    onTimeOff,
    remainingCapacity,
  };
}

function presenceKey(tenantId: string, userId: string): string {
  return `presence:{${tenantId}}:${userId}`;
}

async function readLivePresence(tenantId: string, userIds: string[]) {
  const result = new Map<string, boolean>();
  userIds.forEach((id) => result.set(id, false));
  if (userIds.length === 0) return result;
  try {
    const redis = await getRedis();
    const values = await redis.mGet(
      userIds.map((id) => presenceKey(tenantId, id)),
    );
    userIds.forEach((id, index) => result.set(id, values[index] === "1"));
  } catch {
    // Presence is fail-closed once live tracking is enabled. Legacy profiles
    // have livePresenceEnabled=false and remain backward compatible.
  }
  return result;
}

async function writeLivePresence(
  tenantId: string,
  userId: string,
  config: AgentWorkforceConfig,
): Promise<boolean> {
  try {
    const redis = await getRedis();
    const key = presenceKey(tenantId, userId);
    if (
      config.livePresenceEnabled &&
      config.availability === "AVAILABLE" &&
      config.acceptsNewAssignments
    ) {
      await redis.set(key, "1", { EX: AGENT_PRESENCE_TTL_SECONDS });
      return true;
    }
    await redis.del(key);
  } catch {
    // Fail closed for live presence; the next heartbeat can recover.
  }
  return false;
}

const workforceUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  agentWorkforceConfig: true,
  assignedTeam: { select: { id: true, name: true } },
} satisfies Prisma.UserSelect;

type WorkforceUser = Prisma.UserGetPayload<{
  select: typeof workforceUserSelect;
}>;

function toMember(args: {
  user: WorkforceUser;
  liveOnline: boolean;
  openConversationCount: number;
}): AgentWorkforceMember {
  const config = normalizeAgentWorkforceConfig(args.user.agentWorkforceConfig);
  return {
    id: args.user.id,
    name: args.user.name,
    email: args.user.email,
    role: args.user.role as "AGENT" | "TEAM_LEAD",
    status: args.user.status,
    assignedTeam: args.user.assignedTeam,
    config,
    configured: args.user.agentWorkforceConfig !== null,
    liveOnline: args.liveOnline,
    openConversationCount: args.openConversationCount,
    eligibility: evaluateWorkforceEligibility({
      config,
      liveOnline: args.liveOnline,
      openConversationCount: args.openConversationCount,
      userActive: args.user.status === "ACTIVE",
    }),
  };
}

async function loadConversationCounts(tenantId: string, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, number>();
  const grouped = await prisma.conversation.groupBy({
    by: ["agentId"],
    where: { tenantId, isActive: true, agentId: { in: userIds } },
    _count: { _all: true },
  });
  return new Map(
    grouped.flatMap((row) =>
      row.agentId ? [[row.agentId, row._count._all] as const] : [],
    ),
  );
}

export async function listAgentWorkforce(tenantId: string) {
  const users = await prisma.user.findMany({
    where: { tenantId, role: { in: ["AGENT", "TEAM_LEAD"] } },
    orderBy: [{ status: "asc" }, { name: "asc" }],
    select: workforceUserSelect,
  });
  const userIds = users.map((user) => user.id);
  const [counts, presence] = await Promise.all([
    loadConversationCounts(tenantId, userIds),
    readLivePresence(tenantId, userIds),
  ]);
  return users.map((user) =>
    toMember({
      user,
      liveOnline: presence.get(user.id) ?? false,
      openConversationCount: counts.get(user.id) ?? 0,
    }),
  );
}

/** Read-only mobile directory DTO; excludes shifts, leave reasons and capacity configuration. */
export function toAgentDirectoryMember(
  member: AgentWorkforceMember,
): AgentDirectoryMember {
  return {
    id: member.id,
    name: member.name,
    email: member.email,
    role: member.role,
    assignedTeam: member.assignedTeam,
    availability: member.config.availability,
    liveOnline: member.liveOnline,
    eligibleForRouting: member.eligibility.eligible,
    openConversationCount: member.openConversationCount,
  };
}

export async function listAgentDirectory(
  tenantId: string,
): Promise<AgentDirectoryMember[]> {
  return (await listAgentWorkforce(tenantId))
    .filter((member) => member.status === "ACTIVE")
    .map(toAgentDirectoryMember);
}

async function requireWorkforceUser(tenantId: string, userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, tenantId, role: { in: ["AGENT", "TEAM_LEAD"] } },
    select: workforceUserSelect,
  });
  if (!user) {
    throw new ApiError(
      ErrorCodes.NOT_FOUND,
      404,
      "Workforce member not found.",
    );
  }
  return user;
}

async function hydrateMember(tenantId: string, user: WorkforceUser) {
  const [counts, presence] = await Promise.all([
    loadConversationCounts(tenantId, [user.id]),
    readLivePresence(tenantId, [user.id]),
  ]);
  return toMember({
    user,
    liveOnline: presence.get(user.id) ?? false,
    openConversationCount: counts.get(user.id) ?? 0,
  });
}

export async function updateAgentWorkforce(args: {
  tenantId: string;
  actorRole: UserRole;
  memberId: string;
  input: UpdateAgentWorkforceInput;
}) {
  const user = await requireWorkforceUser(args.tenantId, args.memberId);
  if (!canManageWorkforceMember(args.actorRole, user.role as UserRole)) {
    throw new ApiError(
      ErrorCodes.NOT_FOUND,
      404,
      "Workforce member not found.",
    );
  }
  const config = mergeAgentWorkforceConfig(
    normalizeAgentWorkforceConfig(user.agentWorkforceConfig),
    args.input,
  );
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { agentWorkforceConfig: config as unknown as Prisma.InputJsonValue },
    select: workforceUserSelect,
  });
  if (
    !config.livePresenceEnabled ||
    config.availability !== "AVAILABLE" ||
    !config.acceptsNewAssignments
  ) {
    await writeLivePresence(args.tenantId, user.id, config);
  }
  return hydrateMember(args.tenantId, updated);
}

export async function getOwnAgentWorkforce(tenantId: string, userId: string) {
  return hydrateMember(tenantId, await requireWorkforceUser(tenantId, userId));
}

export async function heartbeatAgentPresence(tenantId: string, userId: string) {
  const user = await requireWorkforceUser(tenantId, userId);
  const config = normalizeAgentWorkforceConfig(user.agentWorkforceConfig);
  await writeLivePresence(tenantId, userId, config);
  return hydrateMember(tenantId, user);
}

export async function setOwnAgentAvailability(args: {
  tenantId: string;
  userId: string;
  availability: AgentAvailability;
}) {
  const user = await requireWorkforceUser(args.tenantId, args.userId);
  const config = mergeAgentWorkforceConfig(
    normalizeAgentWorkforceConfig(user.agentWorkforceConfig),
    { availability: args.availability },
  );
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { agentWorkforceConfig: config as unknown as Prisma.InputJsonValue },
    select: workforceUserSelect,
  });
  await writeLivePresence(args.tenantId, args.userId, config);
  return hydrateMember(args.tenantId, updated);
}

export async function getEligibleRoutingCandidates(
  tenantId: string,
  teamId?: string | null,
  inbox?: { numberId: string | null },
): Promise<RoutingCandidate[]> {
  if (teamId) {
    const team = await prisma.team.findFirst({
      where: { id: teamId, tenantId, allowAutoAssign: true },
      select: { id: true },
    });
    if (!team) return [];
  }
  const users = await prisma.user.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      role: { in: ["AGENT", "TEAM_LEAD"] },
      ...(teamId ? { assignedTeamId: teamId } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      agentWorkforceConfig: true,
      ...(inbox && {
        role: true,
        assignedTeamId: true,
        customRole: { select: { tenantId: true, permissions: true, chatScope: true, numberIds: true } },
      }),
    },
  });
  const candidates = inbox
    ? users.filter((user) => canReadConversationAsMember(tenantId, user, {
        agentId: user.id,
        teamId: teamId ?? null,
        wabaNumberId: inbox.numberId,
      }, null))
    : users;
  const userIds = candidates.map((user) => user.id);
  const [counts, presence] = await Promise.all([
    loadConversationCounts(tenantId, userIds),
    readLivePresence(tenantId, userIds),
  ]);
  return candidates.flatMap((user) => {
    const config = normalizeAgentWorkforceConfig(user.agentWorkforceConfig);
    const openConversationCount = counts.get(user.id) ?? 0;
    const eligibility = evaluateWorkforceEligibility({
      config,
      liveOnline: presence.get(user.id) ?? false,
      openConversationCount,
    });
    return eligibility.eligible
      ? [
          {
            id: user.id,
            name: user.name,
            email: user.email,
            createdAt: user.createdAt,
            openConversationCount,
            maxOpenConversations: config.maxOpenConversations,
          },
        ]
      : [];
  });
}

export async function assertAssignableWorkforceMember(
  tenantId: string,
  userId: string,
  actorRole?: UserRole,
): Promise<{ id: string; name: string }> {
  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      tenantId,
      status: "ACTIVE",
      role: { in: ["AGENT", "TEAM_LEAD"] },
    },
    select: { id: true, name: true, role: true },
  });
  if (
    !user ||
    (actorRole !== undefined &&
      !canManageWorkforceMember(actorRole, user.role as UserRole))
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Assignee must be an active member of this account.",
    );
  }
  return { id: user.id, name: user.name };
}
