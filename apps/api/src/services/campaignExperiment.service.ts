import { createHash, randomUUID } from "node:crypto";
import {
  CampaignStatus,
  CampaignType,
  Prisma,
  prisma,
  type Campaign,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { CampaignHeaderLocation } from "./campaign.service";

export const EXPERIMENT_METRICS = [
  "DELIVERY_RATE",
  "READ_RATE",
  "CLICK_RATE",
  "CONVERSION_RATE",
] as const;
export type ExperimentMetric = (typeof EXPERIMENT_METRICS)[number];

const TERMINAL_STATUSES = new Set<CampaignStatus>([
  CampaignStatus.COMPLETED,
  CampaignStatus.FAILED,
]);

interface MetricSource {
  id: string;
  variantId: string | null;
  status: CampaignStatus;
  abAllocationPercent: number | null;
  abWinner: boolean;
  abWinnerMetric: string | null;
  abWinnerSelectedAt: Date | null;
  totalContacts: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  clickCount: number;
  conversionCount: number;
}

export interface VariantExperimentStats {
  id: string;
  variant: string;
  status: CampaignStatus;
  allocationPercent: number;
  totalContacts: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  clickCount: number;
  conversionCount: number;
  numerator: number;
  denominator: number;
  rate: number;
  confidenceLow: number;
  confidenceHigh: number;
  winner: boolean;
}

function metricNumerator(row: MetricSource, metric: ExperimentMetric): number {
  if (metric === "DELIVERY_RATE") return row.deliveredCount;
  if (metric === "READ_RATE") return row.readCount;
  if (metric === "CLICK_RATE") return row.clickCount;
  return row.conversionCount;
}

/** 95% Wilson score interval for a binomial conversion rate. */
export function wilsonInterval(successes: number, attempts: number) {
  if (attempts <= 0) return { low: 0, high: 0 };
  const z = 1.959963984540054;
  const p = Math.max(0, Math.min(successes, attempts)) / attempts;
  const z2 = z * z;
  const denominator = 1 + z2 / attempts;
  const center = (p + z2 / (2 * attempts)) / denominator;
  const margin =
    (z * Math.sqrt((p * (1 - p) + z2 / (4 * attempts)) / attempts)) /
    denominator;
  return {
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin),
  };
}

// Abramowitz-Stegun approximation. Accurate enough for a product significance
// indicator; raw counts and confidence intervals remain visible to operators.
function erf(value: number): number {
  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value);
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-x * x);
  return sign * y;
}

export function twoProportionSignificance(
  first: { successes: number; attempts: number },
  second: { successes: number; attempts: number },
) {
  if (first.attempts <= 0 || second.attempts <= 0) {
    return { zScore: 0, pValue: 1, statisticallySignificant: false };
  }
  const pooled =
    (first.successes + second.successes) / (first.attempts + second.attempts);
  const standardError = Math.sqrt(
    pooled * (1 - pooled) * (1 / first.attempts + 1 / second.attempts),
  );
  if (standardError === 0) {
    return { zScore: 0, pValue: 1, statisticallySignificant: false };
  }
  const firstRate = first.successes / first.attempts;
  const secondRate = second.successes / second.attempts;
  const zScore = (firstRate - secondRate) / standardError;
  const pValue = 1 - erf(Math.abs(zScore) / Math.sqrt(2));
  return {
    zScore,
    pValue,
    statisticallySignificant: pValue < 0.05,
  };
}

export function buildExperimentResult(
  groupId: string,
  rows: MetricSource[],
  metric: ExperimentMetric = "READ_RATE",
) {
  const variants: VariantExperimentStats[] = rows
    .map((row) => {
      const numerator = Math.min(metricNumerator(row, metric), row.sentCount);
      const denominator = row.sentCount;
      const interval = wilsonInterval(numerator, denominator);
      return {
        id: row.id,
        variant: row.variantId ?? "?",
        status: row.status,
        allocationPercent: row.abAllocationPercent ?? 0,
        totalContacts: row.totalContacts,
        sentCount: row.sentCount,
        deliveredCount: row.deliveredCount,
        readCount: row.readCount,
        clickCount: row.clickCount,
        conversionCount: row.conversionCount,
        numerator,
        denominator,
        rate: denominator > 0 ? numerator / denominator : 0,
        confidenceLow: interval.low,
        confidenceHigh: interval.high,
        winner: row.abWinner,
      };
    })
    .sort((a, b) => a.variant.localeCompare(b.variant));

  const ranked = [...variants].sort(
    (a, b) =>
      b.rate - a.rate ||
      b.denominator - a.denominator ||
      a.variant.localeCompare(b.variant),
  );
  const significance =
    variants.length === 2
      ? twoProportionSignificance(
          {
            successes: variants[0].numerator,
            attempts: variants[0].denominator,
          },
          {
            successes: variants[1].numerator,
            attempts: variants[1].denominator,
          },
        )
      : { zScore: 0, pValue: 1, statisticallySignificant: false };
  const selected = rows.find((row) => row.abWinner);

  return {
    groupId,
    metric,
    readyForWinner:
      variants.length === 2 &&
      variants.every(
        (variant) =>
          TERMINAL_STATUSES.has(variant.status) && variant.denominator > 0,
      ),
    recommendedWinnerId: ranked[0]?.id ?? null,
    selectedWinnerId: selected?.id ?? null,
    selectedWinnerMetric: selected?.abWinnerMetric ?? null,
    winnerSelectedAt: selected?.abWinnerSelectedAt?.toISOString() ?? null,
    significance,
    variants,
  };
}

/** Stable, exact-size, no-overlap allocation for repeated previews/retries. */
export function splitExperimentAudience(
  contactIds: string[],
  allocationA: number,
  seed: string,
) {
  const unique = [...new Set(contactIds)];
  const ranked = unique
    .map((id) => ({
      id,
      hash: createHash("sha256").update(`${seed}:${id}`).digest("hex"),
    }))
    .sort((a, b) => a.hash.localeCompare(b.hash));
  const aCount = Math.round((ranked.length * allocationA) / 100);
  return {
    A: ranked.slice(0, aCount).map((row) => row.id),
    B: ranked.slice(aCount).map((row) => row.id),
  };
}

export async function createCampaignExperiment(input: {
  tenantId: string;
  name: string;
  description?: string;
  templateAId: string;
  templateBId: string;
  bodyParamsA?: string[];
  bodyParamsB?: string[];
  headerLocationA?: CampaignHeaderLocation;
  headerLocationB?: CampaignHeaderLocation;
  contactIds: string[];
  allocationA: number;
  scheduledFor: Date | null;
  showInInbox?: boolean;
  requireRecordedOptIn?: boolean;
}): Promise<{ groupId: string; variants: Campaign[] }> {
  const groupId = randomUUID();
  const split = splitExperimentAudience(
    input.contactIds,
    input.allocationA,
    groupId,
  );
  if (split.A.length === 0 || split.B.length === 0) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "An A/B test needs at least two audience contacts.",
    );
  }
  const status = input.scheduledFor
    ? CampaignStatus.SCHEDULED
    : CampaignStatus.DRAFT;
  const variants = await prisma.$transaction([
    prisma.campaign.create({
      data: {
        tenantId: input.tenantId,
        name: `${input.name} · Variant A`,
        description: input.description,
        type: CampaignType.A_B_TEST,
        status,
        templateId: input.templateAId,
        targetContacts: JSON.stringify({
          contactIds: split.A,
          bodyParams: input.bodyParamsA,
          ...(input.headerLocationA && { headerLocation: input.headerLocationA }),
          abTestGroupId: groupId,
          variant: "A",
          ...(input.requireRecordedOptIn && { requireRecordedOptIn: true }),
        }),
        totalContacts: split.A.length,
        scheduledFor: input.scheduledFor,
        showInInbox: input.showInInbox ?? true,
        variantId: "A",
        abTestGroupId: groupId,
        abAllocationPercent: input.allocationA,
      },
    }),
    prisma.campaign.create({
      data: {
        tenantId: input.tenantId,
        name: `${input.name} · Variant B`,
        description: input.description,
        type: CampaignType.A_B_TEST,
        status,
        templateId: input.templateBId,
        targetContacts: JSON.stringify({
          contactIds: split.B,
          bodyParams: input.bodyParamsB,
          ...(input.headerLocationB && { headerLocation: input.headerLocationB }),
          abTestGroupId: groupId,
          variant: "B",
          ...(input.requireRecordedOptIn && { requireRecordedOptIn: true }),
        }),
        totalContacts: split.B.length,
        scheduledFor: input.scheduledFor,
        showInInbox: input.showInInbox ?? true,
        variantId: "B",
        abTestGroupId: groupId,
        abAllocationPercent: 100 - input.allocationA,
      },
    }),
  ]);
  return { groupId, variants };
}

async function experimentRows(tenantId: string, campaignId: string) {
  const source = await prisma.campaign.findFirst({
    where: { id: campaignId, tenantId },
    select: { abTestGroupId: true },
  });
  if (!source?.abTestGroupId) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "A/B experiment not found.");
  }
  const rows = await prisma.campaign.findMany({
    where: { tenantId, abTestGroupId: source.abTestGroupId },
    orderBy: { variantId: "asc" },
  });
  if (rows.length !== 2) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "A/B experiment is incomplete.",
    );
  }
  return { groupId: source.abTestGroupId, rows };
}

export async function getCampaignExperiment(
  tenantId: string,
  campaignId: string,
  metric: ExperimentMetric = "READ_RATE",
) {
  const experiment = await experimentRows(tenantId, campaignId);
  return buildExperimentResult(experiment.groupId, experiment.rows, metric);
}

export async function selectCampaignExperimentWinner(input: {
  tenantId: string;
  campaignId: string;
  metric: ExperimentMetric;
  variantId?: string;
}) {
  const experiment = await experimentRows(input.tenantId, input.campaignId);
  const result = buildExperimentResult(
    experiment.groupId,
    experiment.rows,
    input.metric,
  );
  if (!result.readyForWinner) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Both variants must finish and send at least one message before selecting a winner.",
    );
  }
  const winnerId = input.variantId
    ? experiment.rows.find((row) => row.variantId === input.variantId)?.id
    : result.recommendedWinnerId;
  if (!winnerId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Winner variant not found.",
    );
  }
  const selectedAt = new Date();
  await prisma.$transaction(
    async (tx) => {
      await tx.campaign.updateMany({
        where: {
          tenantId: input.tenantId,
          abTestGroupId: experiment.groupId,
        },
        data: {
          abWinner: false,
          abWinnerMetric: null,
          abWinnerSelectedAt: null,
        },
      });
      await tx.campaign.update({
        where: { id: winnerId },
        data: {
          abWinner: true,
          abWinnerMetric: input.metric,
          abWinnerSelectedAt: selectedAt,
        },
      });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  return getCampaignExperiment(input.tenantId, winnerId, input.metric);
}

export async function listCampaignExperimentVariants(
  tenantId: string,
  campaignId: string,
) {
  return (await experimentRows(tenantId, campaignId)).rows;
}
