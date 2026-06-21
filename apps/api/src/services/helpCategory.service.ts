import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { slugify } from "./helpCenter.service";

// =====================================================================
// Help Center categories — first-class, orderable. Articles reference a
// category by name (free text), so the listing merges each category with
// a live article count. mergeCategoryCounts is pure + unit-tested.
// =====================================================================

export interface HelpCategoryPublic {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  locale: string;
  sortOrder: number;
  articleCount: number;
  createdAt: string;
  updatedAt: string;
}

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  locale: string;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

function toPublic(c: CategoryRow, articleCount: number): HelpCategoryPublic {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    locale: c.locale,
    sortOrder: c.sortOrder,
    articleCount,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

/** Pure: attach article counts (keyed by category name) to category rows. */
export function mergeCategoryCounts(
  categories: CategoryRow[],
  countsByName: Record<string, number>,
): HelpCategoryPublic[] {
  return categories.map((c) => toPublic(c, countsByName[c.name] ?? 0));
}

export async function listCategories(tenantId: string): Promise<HelpCategoryPublic[]> {
  const cats = await prisma.helpCategory.findMany({
    where: { tenantId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  const grouped = await prisma.helpArticle.groupBy({
    by: ["category"],
    where: { tenantId },
    _count: { _all: true },
  });
  const countsByName: Record<string, number> = {};
  for (const g of grouped) countsByName[g.category] = g._count._all;
  return mergeCategoryCounts(cats, countsByName);
}

export interface CategoryInput {
  name: string;
  description?: string | null;
  locale?: string;
  sortOrder?: number;
}

export async function createCategory(
  tenantId: string,
  input: CategoryInput,
): Promise<HelpCategoryPublic> {
  const locale = (input.locale || "en").trim().toLowerCase();
  const slug = slugify(input.name);
  const dup = await prisma.helpCategory.findUnique({
    where: { tenantId_locale_slug: { tenantId, locale, slug } },
  });
  if (dup) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      `A category "${slug}" already exists for locale ${locale}.`,
    );
  }
  const created = await prisma.helpCategory.create({
    data: {
      tenantId,
      name: input.name.trim(),
      slug,
      locale,
      description: input.description?.trim() || null,
      sortOrder: input.sortOrder ?? 0,
    },
  });
  return toPublic(created, 0);
}

async function findScoped(tenantId: string, id: string): Promise<CategoryRow> {
  const row = await prisma.helpCategory.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Help category not found.");
  }
  return row;
}

export async function updateCategory(
  tenantId: string,
  id: string,
  input: Partial<CategoryInput>,
): Promise<HelpCategoryPublic> {
  const existing = await findScoped(tenantId, id);
  const data: Prisma.HelpCategoryUpdateInput = {};
  if (input.name !== undefined) {
    data.name = input.name.trim();
    const slug = slugify(input.name);
    if (slug !== existing.slug) {
      const dup = await prisma.helpCategory.findUnique({
        where: { tenantId_locale_slug: { tenantId, locale: existing.locale, slug } },
      });
      if (dup && dup.id !== id) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, `Category "${slug}" is already in use.`);
      }
      data.slug = slug;
    }
  }
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;
  if (Object.keys(data).length === 0) return toPublic(existing, 0);
  const updated = await prisma.helpCategory.update({ where: { id }, data });
  return toPublic(updated, 0);
}

export async function deleteCategory(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.helpCategory.delete({ where: { id } });
}
