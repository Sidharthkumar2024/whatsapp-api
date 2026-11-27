import { prisma, type AdPlan, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, type UserRole } from "@nexaflow/shared";
import { z } from "zod";
import { logAudit } from "./audit.service";

export const AD_PLAN_PLATFORMS = ["META", "GOOGLE"] as const;
export const AD_PLAN_OBJECTIVES = ["WHATSAPP_MESSAGES", "WEBSITE_TRAFFIC", "LEAD_GENERATION", "SALES"] as const;
export const AD_PLAN_STATUSES = ["DRAFT", "READY_FOR_REVIEW"] as const;
const CALLS_TO_ACTION = ["LEARN_MORE", "SHOP_NOW", "SEND_MESSAGE", "SIGN_UP"] as const;
type Platform = typeof AD_PLAN_PLATFORMS[number];
export type AdPlanActor = { tenantId: string; userId: string; ipAddress?: string; userAgent?: string };
type Db = Pick<Prisma.TransactionClient, "adPlan" | "user">;

const ISO_COUNTRIES = new Set("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" "));
const httpsUrl = z.string().trim().max(2048).url().refine(value => {
  const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password;
}, "Use an HTTPS URL without embedded credentials.");
const currency = z.string().trim().transform(value => value.toUpperCase()).pipe(z.string().regex(/^[A-Z]{3}$/)).refine(value => {
  const supported = (Intl as typeof Intl & { supportedValuesOf(key: "currency"): string[] }).supportedValuesOf("currency");
  return supported.includes(value) && new Intl.NumberFormat("en", { style: "currency", currency: value }).resolvedOptions().maximumFractionDigits === 2;
}, "Choose a supported currency with two decimal places.");
export const adPlanCreativeSchema = z.object({
  headline: z.string().trim().max(200), primaryText: z.string().trim().max(2000), description: z.string().trim().max(200),
  callToAction: z.enum(CALLS_TO_ACTION), imageUrl: httpsUrl.nullable(),
}).strict();
const fields = {
  name: z.string().trim().max(120), objective: z.enum(AD_PLAN_OBJECTIVES), businessName: z.string().trim().max(80),
  audience: z.string().trim().max(600), destinationUrl: httpsUrl.nullable(), currency,
  dailyBudgetMinor: z.number().int().min(1).max(100_000_000).nullable(), durationDays: z.number().int().min(1).max(90),
  countries: z.array(z.string().trim().transform(value => value.toUpperCase()).refine(value => ISO_COUNTRIES.has(value), "Choose an ISO country code.")).max(10)
    .refine(value => new Set(value).size === value.length, "Choose each country only once."),
  creative: adPlanCreativeSchema.partial(), keywords: z.array(z.string().trim().min(1).max(80)).max(30),
};
export const createAdPlanSchema = z.object(fields).partial().extend({ platform: z.enum(AD_PLAN_PLATFORMS) }).strict();
export const updateAdPlanSchema = z.object(fields).partial().extend({
  expectedRevision: z.number().int().min(1).max(2_147_483_646), platform: z.enum(AD_PLAN_PLATFORMS).optional(), status: z.enum(AD_PLAN_STATUSES).optional(),
}).strict().refine(input => Object.keys(input).some(key => key !== "expectedRevision"), "Change at least one plan field.");

const defaultCreative = { headline: "", primaryText: "", description: "", callToAction: "LEARN_MORE" as const, imageUrl: null };
type Editable = Omit<z.infer<typeof createAdPlanSchema>, "platform">;
function canonical(platform: Platform, input: Editable, before?: AdPlan) {
  return {
    name: input.name ?? before?.name ?? "", objective: input.objective ?? before?.objective ?? (platform === "META" ? "WHATSAPP_MESSAGES" as const : "WEBSITE_TRAFFIC" as const),
    businessName: input.businessName ?? before?.businessName ?? "", audience: input.audience ?? before?.audience ?? "",
    destinationUrl: input.destinationUrl !== undefined ? input.destinationUrl : before?.destinationUrl ?? null,
    currency: input.currency ?? before?.currency ?? "INR", dailyBudgetMinor: input.dailyBudgetMinor !== undefined ? input.dailyBudgetMinor : before?.dailyBudgetMinor ?? null,
    durationDays: input.durationDays ?? before?.durationDays ?? 7, countries: input.countries ?? before?.countries ?? [], keywords: input.keywords ?? before?.keywords ?? [],
    creative: adPlanCreativeSchema.parse({ ...defaultCreative, ...(before ? adPlanCreativeSchema.parse(before.creative) : {}), ...input.creative }),
  };
}

export function adPlanReadiness(platform: Platform, data: ReturnType<typeof canonical>): string[] {
  const issues: string[] = [];
  if (!data.name) issues.push("Add a plan name.");
  if (!data.businessName) issues.push("Add your business name.");
  if (!data.audience) issues.push("Describe the intended audience.");
  if (data.dailyBudgetMinor === null) issues.push("Set a daily budget.");
  if (!data.countries.length) issues.push("Choose at least one country.");
  if (!data.creative.headline) issues.push("Add a headline.");
  if (platform === "GOOGLE") {
    if (data.creative.headline.length > 30) issues.push("Google headlines must be 30 characters or fewer.");
    if (!data.creative.description) issues.push("Add a Google ad description.");
    if (data.creative.description.length > 90) issues.push("Google descriptions must be 90 characters or fewer.");
    if (!data.destinationUrl) issues.push("Add an HTTPS destination website.");
    if (!data.keywords.length) issues.push("Add at least one Google search keyword.");
  } else {
    if (!data.creative.primaryText) issues.push("Add the primary ad text.");
    if (data.objective !== "WHATSAPP_MESSAGES" && !data.destinationUrl) issues.push("Add an HTTPS destination for this objective.");
  }
  return issues;
}

function checkObjective(platform: Platform, objective: string) {
  if (platform === "GOOGLE" && objective === "WHATSAPP_MESSAGES") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a website, lead or sales objective for Google Ads.");
}
const permission = (platform: Platform, write = false) => platform === "META"
  ? write ? Permissions.META_ADS_MANAGE : Permissions.META_ADS_VIEW
  : write ? Permissions.GOOGLE_ADS_MANAGE : Permissions.GOOGLE_ADS_VIEW;
async function actorPermissions(db: Pick<Db, "user">, actor: AdPlanActor) {
  const user = await db.user.findFirst({
    where: { id: actor.userId, tenantId: actor.tenantId, status: "ACTIVE", tenant: { status: "ACTIVE" } },
    select: { role: true, customRole: { select: { tenantId: true, permissions: true } } },
  });
  if (!user) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active workspace account is required.");
  return (required: ReturnType<typeof permission>) => Boolean(RolePermissions[user.role as UserRole]?.includes(required) &&
    (!user.customRole || user.customRole.tenantId === actor.tenantId && user.customRole.permissions.includes(required)));
}
async function authorize(db: Pick<Db, "user">, actor: AdPlanActor, platform: Platform, write = false) {
  if (!(await actorPermissions(db, actor))(permission(platform, write))) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your role cannot access this advertising plan.");
}
function view(row: AdPlan) {
  const data = canonical(row.platform, {}, row);
  return { id: row.id, platform: row.platform, ...data, status: row.status, revision: row.revision,
    plannedSpendMinor: data.dailyBudgetMinor === null ? null : data.dailyBudgetMinor * data.durationDays,
    readinessIssues: adPlanReadiness(row.platform, data), publication: { available: false as const, reason: "Live publication from this planner is unavailable. Review this plan before using the connected advertising platform." },
    createdByUserId: row.createdByUserId, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}
async function owned(db: Pick<Db, "adPlan">, tenantId: string, id: string) {
  const row = await db.adPlan.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Advertising plan not found.");
  return row;
}
const stale = () => new ApiError(ErrorCodes.CONFLICT, 409, "This advertising plan changed. Reload it before saving again.");

export async function listAdPlans(actor: AdPlanActor, platform?: Platform) {
  const can = await actorPermissions(prisma, actor);
  const allowed = AD_PLAN_PLATFORMS.filter(item => can(permission(item)));
  if (!allowed.length || platform && !allowed.includes(platform)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your role cannot access these advertising plans.");
  return (await prisma.adPlan.findMany({ where: { tenantId: actor.tenantId, platform: platform ?? { in: allowed } }, orderBy: [{ updatedAt: "desc" }, { id: "desc" }] })).map(view);
}
export async function getAdPlan(actor: AdPlanActor, id: string) {
  const row = await owned(prisma, actor.tenantId, id);
  await authorize(prisma, actor, row.platform);
  return view(row);
}
export async function createAdPlan(actor: AdPlanActor, raw: unknown) {
  const input = createAdPlanSchema.parse(raw);
  const data = canonical(input.platform, input);
  checkObjective(input.platform, data.objective);
  return prisma.$transaction(async tx => {
    await authorize(tx, actor, input.platform, true);
    const row = await tx.adPlan.create({ data: { ...data, platform: input.platform, tenantId: actor.tenantId, createdByUserId: actor.userId } });
    await logAudit({ ...actor, action: "CREATE", resource: "AdPlan", resourceId: row.id, newValues: { platform: row.platform, status: row.status, revision: row.revision } }, tx);
    return view(row);
  });
}
export async function updateAdPlan(actor: AdPlanActor, id: string, raw: unknown) {
  const input = updateAdPlanSchema.parse(raw);
  return prisma.$transaction(async tx => {
    const before = await owned(tx, actor.tenantId, id);
    await authorize(tx, actor, before.platform, true);
    if (before.revision !== input.expectedRevision) throw stale();
    if (input.platform && input.platform !== before.platform) throw new ApiError(ErrorCodes.CONFLICT, 409, "Create a new plan when switching advertising platforms.");
    const data = canonical(before.platform, input, before);
    checkObjective(before.platform, data.objective);
    const status = input.status ?? before.status;
    const issues = adPlanReadiness(before.platform, data);
    if (status === "READY_FOR_REVIEW" && issues.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, issues.join(" "));
    const changed = await tx.adPlan.updateMany({ where: { id, tenantId: actor.tenantId, revision: input.expectedRevision }, data: { ...data, status, revision: { increment: 1 } } });
    if (changed.count !== 1) throw stale();
    const row = await owned(tx, actor.tenantId, id);
    await logAudit({ ...actor, action: "UPDATE", resource: "AdPlan", resourceId: row.id, oldValues: { revision: before.revision, status: before.status }, newValues: { revision: row.revision, status: row.status, platform: row.platform } }, tx);
    return view(row);
  });
}
export async function deleteAdPlan(actor: AdPlanActor, id: string, expectedRevision: number) {
  return prisma.$transaction(async tx => {
    const before = await owned(tx, actor.tenantId, id);
    await authorize(tx, actor, before.platform, true);
    if (before.revision !== expectedRevision) throw stale();
    const deleted = await tx.adPlan.deleteMany({ where: { id, tenantId: actor.tenantId, revision: expectedRevision } });
    if (deleted.count !== 1) throw stale();
    await logAudit({ ...actor, action: "DELETE", resource: "AdPlan", resourceId: id, oldValues: { platform: before.platform, status: before.status, revision: before.revision } }, tx);
    return { id, deleted: true, revision: expectedRevision };
  });
}
