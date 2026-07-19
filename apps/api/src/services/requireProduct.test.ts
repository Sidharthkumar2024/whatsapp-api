import { beforeEach, describe, expect, it, vi } from "vitest";

// requireProduct: the enforcement point for the Product catalog. Until this
// existed, PartnerProductAccess/CustomerProductAccess could say "disabled"
// and the API would still answer.
//
// These drive the guard through the REAL entitlement resolution (only prisma
// is mocked), because the rule that actually carries risk is inheritance: a
// direct tenant defaults to enabled, but a partner's customer defaults to
// DISABLED until the partner is granted the product. Registering a
// previously-ungated capability as a product can therefore revoke it from
// partner customers — the case worth pinning.

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  customerAccessFindMany: vi.fn(),
  partnerAccessFindMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: mocks.tenantFindUnique },
    product: { findMany: mocks.productFindMany },
    customerProductAccess: { findMany: mocks.customerAccessFindMany },
    partnerProductAccess: { findMany: mocks.partnerAccessFindMany },
  },
  ProductAccessSource: {
    GLOBAL: "GLOBAL",
    SUPER_ADMIN: "SUPER_ADMIN",
    PARTNER: "PARTNER",
  },
  TenantStatus: { ACTIVE: "ACTIVE", DELETED: "DELETED" },
  TenantType: { DIRECT: "DIRECT", WHITE_LABEL: "WHITE_LABEL" },
}));

import { requireProduct } from "./productAccess.service";

const LOCAL_SEO = {
  id: "p_local_seo",
  key: "local_seo",
  name: "Local SEO (GMB)",
  featureKey: "localSeo",
  isGlobalEnabled: true,
  sortOrder: 83,
  addOns: [],
};

/** Run the guard and return the value passed to next() (undefined = allowed). */
async function guard(tenantId?: string) {
  const next = vi.fn();
  await requireProduct("local_seo")({ tenantId } as never, {} as never, next);
  return next.mock.calls[0]?.[0];
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.productFindMany.mockResolvedValue([LOCAL_SEO]);
  mocks.customerAccessFindMany.mockResolvedValue([]);
  mocks.partnerAccessFindMany.mockResolvedValue([]);
});

// `featuresEnabled` is a JSON *string* column, not an object — passing an
// object makes parseLegacyFeatures throw and silently fall back to {}, so the
// legacy override would appear to do nothing. Serialize it like the DB does.
const featuresJson = (flags: Record<string, boolean>) => JSON.stringify(flags);

/** A tenant that owns itself (no partner above it). */
function directTenant(flags: Record<string, boolean> = {}) {
  mocks.tenantFindUnique.mockResolvedValue({
    id: "t1",
    type: "DIRECT",
    parentTenantId: null,
    featuresEnabled: featuresJson(flags),
  });
}

/** A customer sitting underneath a white-label partner. */
function partnerCustomer(flags: Record<string, boolean> = {}) {
  mocks.tenantFindUnique.mockResolvedValue({
    id: "t1",
    type: "DIRECT",
    parentTenantId: "partner1",
    featuresEnabled: featuresJson(flags),
  });
}

describe("requireProduct — direct customers", () => {
  it("allows when the product is globally on and nothing overrides it", async () => {
    directTenant();
    expect(await guard("t1")).toBeUndefined();
  });

  it("blocks with 403 when a customer override disables it", async () => {
    directTenant();
    mocks.customerAccessFindMany.mockResolvedValue([
      { productId: "p_local_seo", enabled: false, source: "SUPER_ADMIN", limits: null },
    ]);
    const err = await guard("t1");
    expect(err.statusCode).toBe(403);
    expect(err.message).toMatch(/Local SEO/);
  });

  it("blocks when the product is killed globally", async () => {
    directTenant();
    mocks.productFindMany.mockResolvedValue([{ ...LOCAL_SEO, isGlobalEnabled: false }]);
    expect((await guard("t1")).statusCode).toBe(403);
  });

  it("blocks when the legacy feature flag is explicitly false", async () => {
    directTenant({ localSeo: false });
    expect((await guard("t1")).statusCode).toBe(403);
  });

  it("still allows when the legacy flag is merely absent (undefined is not false)", async () => {
    directTenant({ someOtherFlag: true });
    expect(await guard("t1")).toBeUndefined();
  });
});

describe("requireProduct — partner customers (the inheritance rule)", () => {
  it("BLOCKS a partner's customer when the partner has not been granted the product", async () => {
    partnerCustomer();
    // This is the migration hazard: registering a previously-ungated
    // capability as a product revokes it from partner customers until
    // PartnerProductAccess is seeded for existing partners.
    expect((await guard("t1")).statusCode).toBe(403);
  });

  it("allows once the partner is granted it", async () => {
    partnerCustomer();
    mocks.partnerAccessFindMany.mockResolvedValue([
      { productId: "p_local_seo", enabled: true, source: "SUPER_ADMIN", limits: null },
    ]);
    expect(await guard("t1")).toBeUndefined();
  });

  it("a customer override still wins over a granted partner", async () => {
    partnerCustomer();
    mocks.partnerAccessFindMany.mockResolvedValue([
      { productId: "p_local_seo", enabled: true, source: "SUPER_ADMIN", limits: null },
    ]);
    mocks.customerAccessFindMany.mockResolvedValue([
      { productId: "p_local_seo", enabled: false, source: "PARTNER", limits: null },
    ]);
    expect((await guard("t1")).statusCode).toBe(403);
  });
});

describe("requireProduct — guard contract", () => {
  it("rejects with 400 and never touches the DB when tenant scope is missing", async () => {
    const err = await guard(undefined);
    expect(err.statusCode).toBe(400);
    expect(mocks.tenantFindUnique).not.toHaveBeenCalled();
  });

  it("surfaces 404 when the product is absent from the catalog (not seeded != not sold)", async () => {
    directTenant();
    mocks.productFindMany.mockResolvedValue([]);
    expect((await guard("t1")).statusCode).toBe(404);
  });

  it("calls next exactly once on the allow path", async () => {
    directTenant();
    const next = vi.fn();
    await requireProduct("local_seo")({ tenantId: "t1" } as never, {} as never, next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
