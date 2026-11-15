import { randomUUID } from "node:crypto";
import { CmsContentStatus, CmsContentType, Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { TEMPLATE_STARTER_CONTENT_WHERE, TEMPLATE_STARTER_SLUG_PREFIX } from "./cms.service";
import { assertTemplateContentPolicy, TEMPLATE_CATEGORIES, TEMPLATE_LIMITS, variableNumbers } from "./whatsappTemplate.service";

const templateIndustry = z.enum([
  "general", "ecommerce", "salon", "clinic", "education", "restaurant",
  "travel", "realEstate", "finance", "events", "services",
]);
const authentication = z.object({
  addSecurityRecommendation: z.boolean().optional(),
  codeExpirationMinutes: z.number().int().min(1).max(90).optional(),
  buttonText: z.string().trim().min(1).max(TEMPLATE_LIMITS.buttonText).optional(),
}).strict();

export const templateStarterCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(TEMPLATE_LIMITS.name).regex(/^[a-z0-9_]+$/),
  category: z.enum(TEMPLATE_CATEGORIES),
  language: z.enum(["en_US", "hi", "gu"]),
  industry: templateIndustry,
  body: z.string().trim().min(1).max(TEMPLATE_LIMITS.body),
  samples: z.record(z.string().regex(/^(?:[1-9]|1[0-9]|20)$/), z.string().trim().min(1).max(200)),
  footer: z.string().trim().max(TEMPLATE_LIMITS.footer).nullable().optional(),
  quickReplies: z.array(z.string().trim().min(1).max(TEMPLATE_LIMITS.buttonText)).max(3).optional(),
  authentication: authentication.nullable().optional(),
  published: z.boolean().optional(),
}).strict();

export const templateStarterUpdateSchema = templateStarterCreateSchema.partial()
  .refine((input) => Object.keys(input).length > 0, "Provide at least one field to update.");
export const templateStarterIdSchema = z.string().regex(/^custom-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);

type StarterInput = z.infer<typeof templateStarterCreateSchema>;
type StarterUpdate = z.infer<typeof templateStarterUpdateSchema>;
type Starter = Omit<StarterInput, "published" | "footer" | "authentication"> & {
  id: string;
  published: boolean;
  footer?: string;
  authentication?: z.infer<typeof authentication>;
};

const selectStarter = {
  id: true, locale: true, title: true, body: true, data: true, status: true, publishedAt: true,
} satisfies Prisma.CmsContentSelect;

function toStarter(row: Prisma.CmsContentGetPayload<{ select: typeof selectStarter }>): Starter {
  const input = templateStarterCreateSchema.parse({
    ...(typeof row.data === "object" && row.data !== null && !Array.isArray(row.data) ? row.data : {}),
    title: row.title,
    body: row.body,
    language: row.locale,
  });
  return { ...input, id: row.id, footer: input.footer ?? undefined, authentication: input.authentication ?? undefined,
    published: row.status === CmsContentStatus.PUBLISHED };
}

function invalid(message: string): never {
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, message);
}

function starterData(input: StarterInput): Prisma.InputJsonObject {
  assertTemplateContentPolicy({ bodyText: input.body, footerText: input.footer });
  const placeholders = variableNumbers(input.body);
  if (/\{\{|\}\}/.test(input.body.replace(/\{\{[1-9]\d*\}\}/g, "")) || /\{\{|\}\}/.test(input.footer ?? "")) {
    invalid("Use numbered placeholders such as {{1}} in the body only.");
  }
  if (placeholders.length !== Object.keys(input.samples).length || placeholders.some((position) => !input.samples[position])) {
    invalid("Provide one sample for each numbered body variable.");
  }
  const quickReplies = input.quickReplies ?? [];
  if (new Set(quickReplies.map((label) => label.toLowerCase())).size !== quickReplies.length) {
    invalid("Quick reply labels must be unique.");
  }
  if (input.category === "AUTHENTICATION") {
    if (!input.authentication || placeholders.length !== 1 || !/^\d{4,8}$/.test(input.samples[1]) || input.footer || quickReplies.length) {
      invalid("Authentication starters require one numeric example code and OTP settings. Use the built-in OTP button and expiration settings.");
    }
  } else if (input.authentication) {
    invalid("OTP settings are only available on Authentication starters.");
  }
  return {
    name: input.name,
    category: input.category,
    industry: input.industry,
    samples: input.samples,
    ...(input.footer ? { footer: input.footer } : {}),
    ...(quickReplies.length ? { quickReplies } : {}),
    ...(input.authentication ? { authentication: input.authentication } : {}),
  };
}

export async function listTemplateStarters(publishedOnly: boolean): Promise<Starter[]> {
  const rows = await prisma.cmsContent.findMany({
    where: { ...TEMPLATE_STARTER_CONTENT_WHERE, ...(publishedOnly ? { status: CmsContentStatus.PUBLISHED } : {}) },
    orderBy: [{ title: "asc" }, { id: "asc" }],
    select: selectStarter,
  });
  return rows.map(toStarter);
}

function mapWriteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") throw new ApiError(ErrorCodes.CONFLICT, 409, "A starter already uses this name and language.");
    if (error.code === "P2034") throw new ApiError(ErrorCodes.CONFLICT, 409, "The starter was edited concurrently. Reload and try again.");
  }
  throw error;
}

export async function createTemplateStarter(input: StarterInput, userId: string): Promise<Starter> {
  try {
    const row = await prisma.cmsContent.create({
      data: {
        id: `custom-${randomUUID()}`,
        type: CmsContentType.PAGE,
        slug: TEMPLATE_STARTER_SLUG_PREFIX + input.name,
        locale: input.language,
        title: input.title,
        body: input.body,
        data: starterData(input),
        status: input.published ? CmsContentStatus.PUBLISHED : CmsContentStatus.DRAFT,
        publishedAt: input.published ? new Date() : null,
        updatedByUserId: userId,
      },
      select: selectStarter,
    });
    return toStarter(row);
  } catch (error) {
    return mapWriteError(error);
  }
}

export async function updateTemplateStarter(id: string, patch: StarterUpdate, userId: string): Promise<Starter> {
  try {
    return await prisma.$transaction(async (tx) => {
      const currentRow = await tx.cmsContent.findFirst({
        where: { ...TEMPLATE_STARTER_CONTENT_WHERE, id: { ...TEMPLATE_STARTER_CONTENT_WHERE.id, equals: id } },
        select: selectStarter,
      });
      if (!currentRow) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Starter template not found.");
      const { id: currentId, ...current } = toStarter(currentRow);
      const input = { ...current, ...patch };
      if (patch.category && patch.category !== "AUTHENTICATION" && patch.authentication === undefined) {
        input.authentication = undefined;
      }
      const updated = await tx.cmsContent.update({
        where: { id: currentId },
        data: {
          slug: TEMPLATE_STARTER_SLUG_PREFIX + input.name,
          locale: input.language,
          title: input.title,
          body: input.body,
          data: starterData(input),
          status: input.published ? CmsContentStatus.PUBLISHED : CmsContentStatus.DRAFT,
          publishedAt: input.published ? currentRow.publishedAt ?? new Date() : null,
          updatedByUserId: userId,
        },
        select: selectStarter,
      });
      return toStarter(updated);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    return mapWriteError(error);
  }
}
