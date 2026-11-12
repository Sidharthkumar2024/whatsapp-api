import { createHash } from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, CampaignStatus, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { assertCampaignQuota } from "./quota.service";

const DAY_MS = 24 * 60 * 60 * 1000;
export const RECURRING_CAMPAIGN_GRACE_MS = 60 * 60 * 1000;
export const CAMPAIGN_RECURRENCE_PREFIX = "recurring:v1:";

export const MAX_RECURRING_RUNS = 24;

const recurrenceConfig = z.object({
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
  totalRuns: z.number().int().min(2).max(MAX_RECURRING_RUNS),
  timeZone: z.string().trim().min(1).max(80).regex(/^[A-Za-z][A-Za-z0-9+_.\/-]*$/),
  /** Optional last day (YYYY-MM-DD, local). Runs after it are dropped; totalRuns still caps. */
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const campaignRecurrenceSchema = recurrenceConfig.strict();
const storedRecurrenceSchema = recurrenceConfig.extend({
  seriesId: z.string().regex(/^[a-f0-9]{24}$/),
  runNumber: z.number().int().min(1).max(12),
  stoppedAt: z.string().datetime().nullable(),
  skippedAt: z.string().datetime().nullable().default(null),
}).refine((value) => value.runNumber <= value.totalRuns);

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

export function recurringCampaignDates(first: Date, config: RecurrenceConfig): Date[] {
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
    if (config.frequency === "DAILY" || config.frequency === "WEEKLY") {
      return firstWallTime + (config.frequency === "DAILY" ? DAY_MS : 7 * DAY_MS) * index;
    }
    const months = config.frequency === "MONTHLY" ? index : 12 * index;
    const y = base.getUTCFullYear();
    const m = base.getUTCMonth() + months;
    const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return Date.UTC(y, m, Math.min(base.getUTCDate(), lastDay), base.getUTCHours(), base.getUTCMinutes(), base.getUTCSeconds(), base.getUTCMilliseconds());
  };
  const untilWall = config.until ? Date.parse(`${config.until}T23:59:59.999Z`) : null;

  const runs = Array.from({ length: config.totalRuns }, (_, index) => index)
    .filter((index) => index === 0 || untilWall === null || wallTarget(index) <= untilWall);
  return runs.map((index) => {
    if (index === 0) return first;
    const target = wallTarget(index);
    // Offsets on both sides of a DST transition let us distinguish a missing
    // time from a repeated time. Choose the earlier instant for repeats.
    const probes = [target - DAY_MS, target, target + DAY_MS];
    const candidates = probes
      .map((probe) => target - (wallTime(probe) - probe))
      .filter((candidate) => wallTime(candidate) === target);
    if (!candidates.length) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A recurring send falls in a skipped local time. Choose a different first send time.");
    }
    return new Date(Math.min(...candidates));
  });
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
    id: `c${createHash("sha256").update(`${seriesId}:${index}`).digest("hex").slice(0, 24)}`,
    status: CampaignStatus.SCHEDULED,
    scheduledFor,
    runEvery: encodeCampaignRecurrence({ ...config, seriesId, runNumber: index + 1, stoppedAt: null, skippedAt: null }),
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
