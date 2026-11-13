import { createHash } from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, CampaignStatus, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { assertCampaignQuota } from "./quota.service";

const DAY_MS = 24 * 60 * 60 * 1000;
export const RECURRING_CAMPAIGN_GRACE_MS = 60 * 60 * 1000;
export const CAMPAIGN_RECURRENCE_PREFIX = "recurring:v1:";

export const MAX_RECURRING_RUNS = 24;

/** Upper bound on a forever series' run number (safety only). */
export const MAX_FOREVER_RUN_NUMBER = 100_000;

const recurrenceConfig = z.object({
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
  interval: z.number().int().min(1).max(12).optional().transform((value) => value === 1 ? undefined : value),
  /** Number of runs; ignored (and optional) when `forever` is set. */
  totalRuns: z.number().int().min(2).max(MAX_RECURRING_RUNS).optional(),
  timeZone: z.string().trim().min(1).max(80).regex(/^[A-Za-z][A-Za-z0-9+_.\/-]*$/),
  /** Optional last day (YYYY-MM-DD, local). Runs after it are dropped; totalRuns still caps. */
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** Repeat until stopped (ADR-086): each run creates the next one. */
  forever: z.boolean().optional(),
});

export const campaignRecurrenceSchema = recurrenceConfig.strict()
  .refine((v) => v.forever === true || v.totalRuns !== undefined, { message: "Choose how many times to repeat, or repeat until stopped.", path: ["totalRuns"] });
const storedRecurrenceSchema = recurrenceConfig.extend({
  seriesId: z.string().regex(/^[a-f0-9]{24}$/),
  // Was capped at 12 while series could have 24 runs; runs 13–24 then lost
  // their series. Now any run number a series can reach (ADR-086).
  runNumber: z.number().int().min(1).max(MAX_FOREVER_RUN_NUMBER),
  stoppedAt: z.string().datetime().nullable(),
  skippedAt: z.string().datetime().nullable().default(null),
  /** First send time, so a forever series can work out the next date. */
  firstAt: z.string().datetime().optional(),
}).refine((value) => value.forever === true || (value.totalRuns !== undefined && value.runNumber <= value.totalRuns));

type RecurrenceConfig = z.infer<typeof campaignRecurrenceSchema>;
export type CampaignRecurrence = z.infer<typeof storedRecurrenceSchema>;

function seriesPrefix(seriesId: string): string {
  return `${CAMPAIGN_RECURRENCE_PREFIX}${seriesId}:`;
}

export function recurringSeriesScope(tenantId: string, seriesId: string): Prisma.CampaignWhereInput {
  return { tenantId, runEvery: { startsWith: seriesPrefix(seriesId) } };
}

// Keep ordinary campaign rows and the legacy cron column backward compatible.
// Each row's messages and counters belong exclusively to that occurrence.
export function encodeCampaignRecurrence(recurrence: CampaignRecurrence): string {
  return `${seriesPrefix(recurrence.seriesId)}${JSON.stringify(recurrence)}`;
}

export function readCampaignRecurrence(value?: string | null): CampaignRecurrence | null {
  if (!value?.startsWith(CAMPAIGN_RECURRENCE_PREFIX)) return null;
  const jsonStart = value.indexOf(":", CAMPAIGN_RECURRENCE_PREFIX.length);
  if (jsonStart < 0) return null;
  try {
    const parsed = storedRecurrenceSchema.safeParse(JSON.parse(value.slice(jsonStart + 1)));
    return parsed.success && value.startsWith(seriesPrefix(parsed.data.seriesId)) ? parsed.data : null;
  } catch {
    return null;
  }
}

export function exposeCampaignRecurrences<T extends { runEvery: string | null }>(campaigns: T[]) {
  const stops = new Map<string, string>();
  const parsed = campaigns.map((campaign) => {
    const recurrence = readCampaignRecurrence(campaign.runEvery);
    if (recurrence?.stoppedAt) stops.set(recurrence.seriesId, recurrence.stoppedAt);
    return { ...campaign, recurrence };
  });
  return parsed.map((campaign) => {
    if (!campaign.recurrence) return campaign;
    return {
      ...campaign,
      recurrence: {
        ...campaign.recurrence,
        stoppedAt: stops.get(campaign.recurrence.seriesId) ?? null,
      },
    };
  });
}

export function recurringCampaignDates(first: Date, config: RecurrenceConfig, upTo?: number, startAt = 0): Date[] {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: config.timeZone,
      calendar: "iso8601",
      numberingSystem: "latn",
      hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a valid IANA time zone for this broadcast.");
  }

  const wallTime = (instant: number) => {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) + instant % 1000;
  };
  const firstWallTime = wallTime(first.getTime());
  const base = new Date(firstWallTime);
  // Wall-clock time of run n. Months and years keep the day of the month,
  // clamped to shorter months (31 Jan → 28/29 Feb → 31 Mar).
  const wallTarget = (index: number) => {
    const steps = index * (config.interval ?? 1);
    if (config.frequency === "DAILY" || config.frequency === "WEEKLY") {
      return firstWallTime + (config.frequency === "DAILY" ? DAY_MS : 7 * DAY_MS) * steps;
    }
    const months = config.frequency === "MONTHLY" ? steps : 12 * steps;
    const y = base.getUTCFullYear();
    const m = base.getUTCMonth() + months;
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(base.getUTCDate(), lastDay), base.getUTCHours(), base.getUTCMinutes(), base.getUTCSeconds(), base.getUTCMilliseconds());
  };
  const untilWall = config.until ? Date.parse(`${config.until}T23:59:59.999Z`) : null;

  // A forever series is created one run at a time; `upTo` asks for the
  // first n dates of it.
  const count = upTo ?? (config.forever ? 1 : config.totalRuns ?? 0);
  const runs = Array.from({ length: Math.max(0, count - startAt) }, (_, index) => startAt + index)
    .filter((index) => {
      if (index === 0) return true;
      const target = wallTarget(index);
      if (!Number.isFinite(target) || target >= Date.UTC(10000, 0, 1)) {
        if (config.forever) return false;
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The repeat schedule exceeds the supported date range.");
      }
      return untilWall === null || target <= untilWall;
    });
  return runs.map((index) => {
    if (index === 0) return first;
    const target = wallTarget(index);
    // Offsets on both sides of a DST transition let us distinguish a missing
    // time from a repeated time. Choose the earlier instant for repeats.
    const probes = [target - DAY_MS, target, target + DAY_MS];
    const possible = probes.map((probe) => target - (wallTime(probe) - probe));
    const candidates = possible.filter((candidate) => wallTime(candidate) === target);
    if (!candidates.length) {
      // Shift an ongoing series through the spring gap for this occurrence
      // only. Subsequent runs still use the original local clock time.
      const shifted = config.forever ? possible.filter((candidate) => wallTime(candidate) > target) : [];
      if (shifted.length) return new Date(Math.min(...shifted));
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A recurring send falls in a skipped local time. Choose a different first send time.");
    }
    return new Date(Math.min(...candidates));
  });
}

function occurrenceId(seriesId: string, index: number): string {
  return `c${createHash("sha256").update(`${seriesId}:${index}`).digest("hex").slice(0, 24)}`;
}

/** Pure: when run `runNumber + 1` of a forever series is due, or null if `until` has passed. */
export function nextForeverRunDate(recurrence: CampaignRecurrence): Date | null {
  if (!recurrence.forever || !recurrence.firstAt || recurrence.runNumber >= MAX_FOREVER_RUN_NUMBER) return null;
  const [next] = recurringCampaignDates(new Date(recurrence.firstAt), recurrence, recurrence.runNumber + 1, recurrence.runNumber);
  return next ?? null;
}

/**
 * Forever series (ADR-086): create the next run when this one starts.
 * Idempotent (deterministic id), stops when the series was stopped, when
 * `until` has passed, or when the plan's campaign limit is reached.
 */
export async function scheduleNextForeverRun(campaign: {
  id: string; tenantId: string; runEvery: string | null; name: string; description: string | null; type: string;
  templateId: string | null; targetContacts: string; showInInbox?: boolean;
}): Promise<"created" | "exists" | "stopped" | "ended" | "limit" | "not_forever"> {
  const recurrence = readCampaignRecurrence(campaign.runEvery);
  if (!recurrence?.forever) return "not_forever";
  if (!campaign.templateId) return "ended";
  if (recurrence.stoppedAt) return "stopped";
  const stopped = await prisma.campaign.findFirst({
    where: { ...recurringSeriesScope(campaign.tenantId, recurrence.seriesId), runEvery: { contains: '"stoppedAt":"' } },
    select: { id: true },
  });
  if (stopped) return "stopped";
  const next = nextForeverRunDate(recurrence);
  if (!next) return "ended";
  try {
    await prisma.$transaction(async (tx) => {
      await assertCampaignQuota(campaign.tenantId, 1, tx);
      await tx.campaign.create({
        data: {
          id: occurrenceId(recurrence.seriesId, recurrence.runNumber),
          tenantId: campaign.tenantId,
          name: campaign.name,
          description: campaign.description,
          type: campaign.type as Prisma.CampaignUncheckedCreateInput["type"],
          templateId: campaign.templateId!,
          targetContacts: campaign.targetContacts,
          showInInbox: campaign.showInInbox ?? true,
          status: CampaignStatus.SCHEDULED,
          scheduledFor: next,
          runEvery: encodeCampaignRecurrence({ ...recurrence, runNumber: recurrence.runNumber + 1, stoppedAt: null, skippedAt: null }),
        },
      });
    }, { isolationLevel: "Serializable" });
    return "created";
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "exists";
    if (error instanceof ApiError && (error.statusCode === 402 || error.statusCode === 403)) return "limit";
    throw error;
  }
}

type RecurringCampaignInput = Pick<Prisma.CampaignUncheckedCreateInput,
  "tenantId" | "name" | "description" | "type" | "templateId" | "targetContacts">;

export async function createRecurringCampaign(
  input: RecurringCampaignInput,
  dates: Date[],
  config: RecurrenceConfig,
  actor: { userId: string; ipAddress: string; userAgent: string },
) {
  // A client retry with the same broadcast specification returns the original
  // series. Distinct primary keys arbitrate both API and worker races.
  const seriesId = createHash("sha256")
    .update(JSON.stringify([input, dates.map((date) => date.toISOString()), config]))
    .digest("hex").slice(0, 24);
  const occurrences = dates.map((scheduledFor, index) => ({
    ...input,
    id: occurrenceId(seriesId, index),
    status: CampaignStatus.SCHEDULED,
    scheduledFor,
    runEvery: encodeCampaignRecurrence({
      ...config, seriesId, runNumber: index + 1, stoppedAt: null, skippedAt: null,
      ...(config.forever ? { firstAt: dates[0].toISOString() } : {}),
    }),
  }));
  const [first, ...remaining] = occurrences;
  const existingScope = { id: first.id, ...recurringSeriesScope(input.tenantId, seriesId) };

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await tx.campaign.findFirst({ where: existingScope });
        if (existing) return existing;
        await assertCampaignQuota(input.tenantId, occurrences.length, tx);
        const campaign = await tx.campaign.create({ data: first });
        await tx.campaign.createMany({ data: remaining });
        await tx.auditLog.create({ data: {
          tenantId: input.tenantId,
          ...actor,
          action: "CREATE",
          resource: "Campaign",
          resourceId: campaign.id,
          newValues: JSON.stringify({ name: campaign.name, status: campaign.status, seriesId, ...config }),
        } });
        return campaign;
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (error.code === "P2002") {
        const existing = await prisma.campaign.findFirst({ where: existingScope });
        if (existing) return existing;
      }
      if (error.code !== "P2034" || attempt >= 2) throw error;
    }
  }
}
