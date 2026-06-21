import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// Help Center — public-facing knowledge articles. CRUD + lifecycle
// (DRAFT -> PUBLISHED -> ARCHIVED). slugify / buildExcerpt are pure and
// unit-tested; everything else is tenant-scoped Prisma access.
// =====================================================================

export const ARTICLE_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

/** Pure: turn a title into a URL-safe slug. */
export function slugify(input: string): string {
  const slug = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug || "untitled";
}

/** Pure: collapse whitespace and truncate to a short excerpt. */
export function buildExcerpt(content: string, max = 160): string {
  const text = content.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export interface HelpArticlePublic {
  id: string;
  title: string;
  slug: string;
  category: string;
  locale: string;
  content: string;
  excerpt: string | null;
  status: ArticleStatus;
  authorName: string | null;
  views: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ArticleRow {
  id: string;
  title: string;
  slug: string;
  category: string;
  locale: string;
  content: string;
  excerpt: string | null;
  status: string;
  authorName: string | null;
  views: number;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toPublic(a: ArticleRow): HelpArticlePublic {
  return {
    id: a.id,
    title: a.title,
    slug: a.slug,
    category: a.category,
    locale: a.locale,
    content: a.content,
    excerpt: a.excerpt,
    status: a.status as ArticleStatus,
    authorName: a.authorName,
    views: a.views,
    publishedAt: a.publishedAt?.toISOString() ?? null,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export interface CreateArticleInput {
  title: string;
  content: string;
  category?: string;
  locale?: string;
  slug?: string;
  authorName?: string;
  publish?: boolean;
}

export async function createArticle(
  tenantId: string,
  input: CreateArticleInput,
): Promise<HelpArticlePublic> {
  const locale = (input.locale || "en").trim().toLowerCase();
  const slug = slugify(input.slug || input.title);
  const dup = await prisma.helpArticle.findUnique({
    where: { tenantId_locale_slug: { tenantId, locale, slug } },
  });
  if (dup) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      `An article with slug "${slug}" already exists for locale ${locale}.`,
    );
  }
  const publish = input.publish === true;
  const created = await prisma.helpArticle.create({
    data: {
      tenantId,
      title: input.title.trim(),
      slug,
      locale,
      category: (input.category || "General").trim() || "General",
      content: input.content,
      excerpt: buildExcerpt(input.content),
      status: publish ? "PUBLISHED" : "DRAFT",
      authorName: input.authorName?.trim() || null,
      publishedAt: publish ? new Date() : null,
    },
  });
  return toPublic(created);
}

async function findScoped(tenantId: string, id: string): Promise<ArticleRow> {
  const row = await prisma.helpArticle.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Help article not found.");
  }
  return row;
}

export async function getArticle(tenantId: string, id: string): Promise<HelpArticlePublic> {
  return toPublic(await findScoped(tenantId, id));
}

export interface UpdateArticleInput {
  title?: string;
  content?: string;
  category?: string;
  slug?: string;
  authorName?: string | null;
}

export async function updateArticle(
  tenantId: string,
  id: string,
  input: UpdateArticleInput,
): Promise<HelpArticlePublic> {
  const existing = await findScoped(tenantId, id);
  const data: Prisma.HelpArticleUpdateInput = {};
  if (input.title !== undefined) data.title = input.title.trim();
  if (input.category !== undefined) data.category = input.category.trim() || "General";
  if (input.authorName !== undefined) data.authorName = input.authorName?.trim() || null;
  if (input.content !== undefined) {
    data.content = input.content;
    data.excerpt = buildExcerpt(input.content);
  }
  if (input.slug !== undefined) {
    const slug = slugify(input.slug);
    if (slug !== existing.slug) {
      const dup = await prisma.helpArticle.findUnique({
        where: { tenantId_locale_slug: { tenantId, locale: existing.locale, slug } },
      });
      if (dup) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, `Slug "${slug}" is already in use.`);
      }
      data.slug = slug;
    }
  }
  if (Object.keys(data).length === 0) return toPublic(existing);
  const updated = await prisma.helpArticle.update({ where: { id }, data });
  return toPublic(updated);
}

export async function publishArticle(tenantId: string, id: string): Promise<HelpArticlePublic> {
  const existing = await findScoped(tenantId, id);
  if (existing.status === "PUBLISHED") return toPublic(existing);
  const updated = await prisma.helpArticle.update({
    where: { id },
    data: { status: "PUBLISHED", publishedAt: new Date() },
  });
  return toPublic(updated);
}

export async function archiveArticle(tenantId: string, id: string): Promise<HelpArticlePublic> {
  const existing = await findScoped(tenantId, id);
  if (existing.status === "ARCHIVED") return toPublic(existing);
  const updated = await prisma.helpArticle.update({
    where: { id },
    data: { status: "ARCHIVED" },
  });
  return toPublic(updated);
}

export async function deleteArticle(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.helpArticle.delete({ where: { id } });
}

export async function listArticles(
  tenantId: string,
  opts: {
    page?: number;
    limit?: number;
    status?: string;
    category?: string;
    locale?: string;
    search?: string;
  } = {},
): Promise<{
  articles: HelpArticlePublic[];
  pagination: { page: number; limit: number; total: number };
}> {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 25));
  const where: Prisma.HelpArticleWhereInput = { tenantId };
  if (opts.status && ARTICLE_STATUSES.includes(opts.status as ArticleStatus)) {
    where.status = opts.status;
  }
  if (opts.category) where.category = opts.category;
  if (opts.locale) where.locale = opts.locale.toLowerCase();
  if (opts.search?.trim()) {
    const q = opts.search.trim();
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { content: { contains: q, mode: "insensitive" } },
    ];
  }
  const [total, rows] = await prisma.$transaction([
    prisma.helpArticle.count({ where }),
    prisma.helpArticle.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { articles: rows.map(toPublic), pagination: { page, limit, total } };
}

// ---------------------------------------------------------------------------
// Public reader — only PUBLISHED articles, projected without editor fields.
// ---------------------------------------------------------------------------

export interface HelpArticleSummary {
  title: string;
  slug: string;
  category: string;
  excerpt: string | null;
  publishedAt: string | null;
}

export interface HelpArticleReader extends HelpArticleSummary {
  content: string;
  views: number;
}

function toReaderSummary(a: ArticleRow): HelpArticleSummary {
  return {
    title: a.title,
    slug: a.slug,
    category: a.category,
    excerpt: a.excerpt,
    publishedAt: a.publishedAt?.toISOString() ?? null,
  };
}

/** Pure: group articles by category, preserving first-seen order. */
export function groupArticlesByCategory<T extends { category: string }>(
  articles: T[],
): Array<{ category: string; articles: T[] }> {
  const order: string[] = [];
  const map = new Map<string, T[]>();
  for (const a of articles) {
    if (!map.has(a.category)) {
      map.set(a.category, []);
      order.push(a.category);
    }
    map.get(a.category)!.push(a);
  }
  return order.map((category) => ({ category, articles: map.get(category)! }));
}

export async function listPublishedArticles(
  tenantId: string,
  opts: { category?: string; locale?: string; search?: string } = {},
): Promise<HelpArticleSummary[]> {
  const where: Prisma.HelpArticleWhereInput = { tenantId, status: "PUBLISHED" };
  if (opts.category) where.category = opts.category;
  if (opts.locale) where.locale = opts.locale.toLowerCase();
  if (opts.search?.trim()) {
    const q = opts.search.trim();
    where.OR = [
      { title: { contains: q, mode: "insensitive" } },
      { content: { contains: q, mode: "insensitive" } },
    ];
  }
  const rows = await prisma.helpArticle.findMany({
    where,
    orderBy: [{ category: "asc" }, { publishedAt: "desc" }],
    take: 200,
  });
  return rows.map(toReaderSummary);
}

export async function getPublishedArticleBySlug(
  tenantId: string,
  slug: string,
  locale = "en",
): Promise<HelpArticleReader> {
  const row = await prisma.helpArticle.findFirst({
    where: { tenantId, slug, locale: locale.toLowerCase(), status: "PUBLISHED" },
  });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Article not found.");
  }
  // Best-effort view counter — never block the read on it.
  await prisma.helpArticle.update({ where: { id: row.id }, data: { views: { increment: 1 } } });
  return { ...toReaderSummary(row), content: row.content, views: row.views + 1 };
}
