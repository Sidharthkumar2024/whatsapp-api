import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { isUniqueViolation, normalizeRetailerId, validateProductInput } from "./commerceCore";
import { mapMetaProducts, type MetaCatalogProduct } from "./commerceCatalogSync";

// =====================================================================
// Commerce — WhatsApp catalog + products. Relation-free (tenantId scalar).
// Prices are integer minor units. Meta catalog connect/sync + orders land in
// following slices. Tenant-scoped find-then-act throughout.
// =====================================================================

export interface CatalogView {
  id: string;
  name: string;
  metaCatalogId: string | null;
  status: string;
  productCount: number;
  createdAt: string;
}

export async function listCatalogs(tenantId: string): Promise<CatalogView[]> {
  const rows = await prisma.commerceCatalog.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
  });
  const counts = await prisma.catalogProduct.groupBy({
    by: ["catalogId"],
    where: { tenantId },
    _count: { _all: true },
  } as never) as unknown as Array<{ catalogId: string; _count: { _all: number } }>;
  const countMap = new Map(counts.map((c) => [c.catalogId, c._count._all]));
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    metaCatalogId: c.metaCatalogId,
    status: c.status,
    productCount: countMap.get(c.id) ?? 0,
    createdAt: c.createdAt.toISOString(),
  }));
}

async function findCatalog(tenantId: string, id: string) {
  const row = await prisma.commerceCatalog.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Catalog not found.");
  return row;
}

export async function createCatalog(tenantId: string, name: string): Promise<CatalogView> {
  const c = await prisma.commerceCatalog.create({
    data: { tenantId, name: name.trim(), status: "DRAFT" as never },
  });
  return {
    id: c.id,
    name: c.name,
    metaCatalogId: c.metaCatalogId,
    status: c.status,
    productCount: 0,
    createdAt: c.createdAt.toISOString(),
  };
}

export async function deleteCatalog(tenantId: string, id: string): Promise<void> {
  await findCatalog(tenantId, id);
  await prisma.catalogProduct.deleteMany({ where: { tenantId, catalogId: id } });
  await prisma.commerceCatalog.delete({ where: { id } });
}

/** Link a catalog to a Meta product catalog (enables sync). */
export async function connectMetaCatalog(
  tenantId: string,
  id: string,
  metaCatalogId: string,
): Promise<{ id: string; metaCatalogId: string | null; status: string }> {
  await findCatalog(tenantId, id);
  const c = await prisma.commerceCatalog.update({
    where: { id },
    data: { metaCatalogId: metaCatalogId.trim(), status: "CONNECTED" as never },
  });
  return { id: c.id, metaCatalogId: c.metaCatalogId, status: c.status };
}

/** Return the linked Meta catalog id (throws if the catalog isn't connected). */
export async function requireMetaCatalogId(tenantId: string, id: string): Promise<string> {
  const c = await findCatalog(tenantId, id);
  if (!c.metaCatalogId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect a Meta catalog first.");
  }
  return c.metaCatalogId;
}

/**
 * Import products from Meta into a catalog. `fetchProducts` is injected so the
 * pure mapping/upsert flow is testable; the route supplies the live Graph fetch.
 * Upserts on (catalog, retailerId) so re-syncing updates rather than duplicates.
 */
export async function syncCatalogProducts(
  tenantId: string,
  id: string,
  fetchProducts: () => Promise<MetaCatalogProduct[]>,
): Promise<{ synced: number }> {
  await findCatalog(tenantId, id);
  const mapped = mapMetaProducts(await fetchProducts());
  for (const m of mapped) {
    await prisma.catalogProduct.upsert({
      where: { catalogId_retailerId: { catalogId: id, retailerId: m.retailerId } },
      create: {
        tenantId,
        catalogId: id,
        retailerId: m.retailerId,
        title: m.title,
        description: m.description,
        price: m.price,
        currency: m.currency,
        imageUrl: m.imageUrl,
        availability: m.availability as never,
      },
      update: {
        title: m.title,
        description: m.description,
        price: m.price,
        currency: m.currency,
        imageUrl: m.imageUrl,
        availability: m.availability as never,
      },
    });
  }
  return { synced: mapped.length };
}

export interface ProductView {
  id: string;
  catalogId: string;
  retailerId: string;
  title: string;
  description: string | null;
  price: number;
  currency: string;
  imageUrl: string | null;
  availability: string;
}

function toProductView(p: {
  id: string;
  catalogId: string;
  retailerId: string;
  title: string;
  description: string | null;
  price: number;
  currency: string;
  imageUrl: string | null;
  availability: string;
}): ProductView {
  return {
    id: p.id,
    catalogId: p.catalogId,
    retailerId: p.retailerId,
    title: p.title,
    description: p.description,
    price: p.price,
    currency: p.currency,
    imageUrl: p.imageUrl,
    availability: p.availability,
  };
}

export async function listProducts(tenantId: string, catalogId: string): Promise<ProductView[]> {
  await findCatalog(tenantId, catalogId);
  const rows = await prisma.catalogProduct.findMany({
    where: { tenantId, catalogId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((r) => toProductView(r as never));
}

export interface ProductInput {
  retailerId: string;
  title: string;
  description?: string | null;
  price: number;
  currency?: string;
  imageUrl?: string | null;
  availability?: "IN_STOCK" | "OUT_OF_STOCK" | "PREORDER";
}

export async function createProduct(
  tenantId: string,
  catalogId: string,
  input: ProductInput,
): Promise<ProductView> {
  await findCatalog(tenantId, catalogId);
  const errors = validateProductInput(input);
  if (errors.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, errors.join("; "));
  try {
    const p = await prisma.catalogProduct.create({
      data: {
        tenantId,
        catalogId,
        retailerId: normalizeRetailerId(input.retailerId),
        title: input.title.trim(),
        description: input.description?.trim() || null,
        price: input.price,
        currency: input.currency ?? "INR",
        imageUrl: input.imageUrl?.trim() || null,
        availability: (input.availability ?? "IN_STOCK") as never,
      },
    });
    return toProductView(p as never);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "A product with that SKU already exists in this catalog.");
    }
    throw err;
  }
}

async function findProduct(tenantId: string, id: string) {
  const row = await prisma.catalogProduct.findFirst({ where: { id, tenantId } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Product not found.");
  return row;
}

export async function updateProduct(
  tenantId: string,
  id: string,
  input: Partial<ProductInput>,
): Promise<ProductView> {
  await findProduct(tenantId, id);
  if (input.price !== undefined || input.title !== undefined || input.retailerId !== undefined) {
    const errors = validateProductInput({
      title: input.title ?? "valid",
      retailerId: input.retailerId ?? "valid",
      price: input.price ?? 0,
      currency: input.currency,
    });
    if (errors.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, errors.join("; "));
  }
  const data: Record<string, unknown> = {};
  if (input.retailerId !== undefined) data.retailerId = normalizeRetailerId(input.retailerId);
  if (input.title !== undefined) data.title = input.title.trim();
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.price !== undefined) data.price = input.price;
  if (input.currency !== undefined) data.currency = input.currency;
  if (input.imageUrl !== undefined) data.imageUrl = input.imageUrl?.trim() || null;
  if (input.availability !== undefined) data.availability = input.availability as never;
  try {
    const p = await prisma.catalogProduct.update({ where: { id }, data });
    return toProductView(p as never);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "A product with that SKU already exists in this catalog.");
    }
    throw err;
  }
}

export async function deleteProduct(tenantId: string, id: string): Promise<void> {
  await findProduct(tenantId, id);
  await prisma.catalogProduct.delete({ where: { id } });
}
