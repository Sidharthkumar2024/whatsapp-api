import { assertUnmanagedHostname } from "../lib/resellerManagedHost";
import { assertPartnerFirstTermPaid, firstTermPaymentSelect } from "./partnerFirstTerm.service";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, DomainPortalType, DomainStatus, ErrorCodes, TenantType } from "@nexaflow/shared";
import { buildDomainRecords, normalizeDomain } from "./domain.service";
import { tierFeeStatus } from "./partnerProgram.service";

/**
 * White-Label Service - Partner branding customization
 * 
 * Purpose: Partners can customize the appearance of their customer portals
 * with custom logos, colors, fonts, and CSS.
 * 
 * Multi-tenancy: Branding is unique per tenant, accessed via branding relation
 * Security: Only tenant owners can update their branding
 */

export interface BrandingInput {
  logoUrl?: string;
  logoSquareUrl?: string;
  faviconUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  fontFamily?: string;
  fontUrl?: string;
  customCss?: string;
}

const THEME_DEFAULTS = {
  primaryColor: "#0066cc",
  secondaryColor: "#f0f0f0",
  accentColor: "#ff6600",
  fontFamily: "Inter",
};

type SetupBranding = Pick<BrandingInput,
  "logoUrl" | "logoSquareUrl" | "faviconUrl" |
  "primaryColor" | "secondaryColor" | "accentColor" | "fontFamily"
> & { brandName?: string };

/** Save the brand and reserve its exact customer hostname together. */
export async function prepareWhiteLabelSetup(
  tenantId: string,
  hostname: string,
  branding: SetupBranding,
  now = new Date(),
) {
  const domain = normalizeDomain(hostname);
  assertUnmanagedHostname(domain);
  const run = () => prisma.$transaction(async (tx) => {
    const partner = await tx.tenant.findFirst({
      where: { id: tenantId, type: TenantType.WHITE_LABEL },
      select: {
        status: true,
        domainAsleepSince: true,
        partnerTierSince: true,
        ...firstTermPaymentSelect,
        partnerTier: { select: { whiteLabel: true, isActive: true, feePaise: true, termMonths: true } },
      },
    });
    if (!partner || partner.status !== "ACTIVE") {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active partner workspace is required.");
    }
    if (partner.partnerTier && (!partner.partnerTier.whiteLabel || !partner.partnerTier.isActive)) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your partner plan does not include white-label setup.");
    }
    assertPartnerFirstTermPaid(partner);
    const fee = tierFeeStatus(partner.partnerTier, partner.partnerTierPaidUntil, now, partner.partnerTierSince);
    if (fee.overdue) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Pay the overdue fee from Partner plan to continue.");
    }

    const existing = await tx.domain.findUnique({ where: { domain } });
    if (existing && (existing.tenantId !== tenantId || existing.portalType !== DomainPortalType.CUSTOMER)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This hostname is already connected.");
    }
    if (existing?.status === DomainStatus.SUSPENDED) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Reactivate this hostname from Manage domains first.");
    }

    const savedDomain = existing ?? await tx.domain.create({
      data: { tenantId, ...buildDomainRecords(domain, DomainPortalType.CUSTOMER) },
    });
    const savedBranding = await tx.branding.upsert({
      where: { tenantId },
      create: { tenantId, ...THEME_DEFAULTS, ...branding },
      update: branding,
    });
    return { domain: savedDomain, branding: savedBranding, created: !existing, asleep: Boolean(partner.domainAsleepSince) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

  try {
    return await run();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2002", "P2034"].includes(error.code)) throw error;
    return run();
  }
}

/**
 * Get branding for a tenant
 * - Returns default branding if none exists
 * - Creates branding record on first access
 */
export async function getBranding(tenantId: string) {
  let branding = await prisma.branding.findUnique({
    where: { tenantId },
  });

  // Create default branding if not exists
  if (!branding) {
    branding = await prisma.branding.create({
      data: {
        tenantId,
        ...THEME_DEFAULTS,
      },
    });
  }

  return branding;
}

/**
 * Update branding for a tenant
 */
export async function updateBranding(
  tenantId: string,
  input: BrandingInput
): Promise<any> {
  // Validate tenant exists
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true },
  });

  if (!tenant) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tenant not found.");
  }

  // Validate color inputs if provided
  if (input.primaryColor && !isValidColor(input.primaryColor)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invalid primaryColor format. Use hex color (e.g., #0066cc)."
    );
  }
  if (input.secondaryColor && !isValidColor(input.secondaryColor)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invalid secondaryColor format. Use hex color (e.g., #f0f0f0)."
    );
  }
  if (input.accentColor && !isValidColor(input.accentColor)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invalid accentColor format. Use hex color (e.g., #ff6600)."
    );
  }

  // Validate URLs if provided
  if (input.logoUrl && !isValidUrl(input.logoUrl)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invalid logoUrl format. Must be a valid URL."
    );
  }
  if (input.logoSquareUrl && !isValidUrl(input.logoSquareUrl)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invalid logoSquareUrl format. Must be a valid URL."
    );
  }
  if (input.faviconUrl && !isValidUrl(input.faviconUrl)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invalid faviconUrl format. Must be a valid URL."
    );
  }
  if (input.fontUrl && !isValidUrl(input.fontUrl)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invalid fontUrl format. Must be a valid URL."
    );
  }

  // Ensure branding record exists
  await getBranding(tenantId);

  // Update branding
  const updated = await prisma.branding.update({
    where: { tenantId },
    data: {
      logoUrl: input.logoUrl ?? undefined,
      logoSquareUrl: input.logoSquareUrl ?? undefined,
      faviconUrl: input.faviconUrl ?? undefined,
      primaryColor: input.primaryColor ?? undefined,
      secondaryColor: input.secondaryColor ?? undefined,
      accentColor: input.accentColor ?? undefined,
      fontFamily: input.fontFamily ?? undefined,
      fontUrl: input.fontUrl ?? undefined,
      customCss: input.customCss ?? undefined,
    },
  });

  return updated;
}

/**
 * Reset specific branding field to default
 */
export async function resetBrandingField(
  tenantId: string,
  field: keyof BrandingInput
): Promise<any> {
  // Ensure branding record exists
  await getBranding(tenantId);

  const defaults: Record<keyof BrandingInput, string | null> = {
    logoUrl: null,
    logoSquareUrl: null,
    faviconUrl: null,
    ...THEME_DEFAULTS,
    fontUrl: null,
    customCss: null,
  };

  const updated = await prisma.branding.update({
    where: { tenantId },
    data: {
      [field]: defaults[field],
    },
  });

  return updated;
}

export function resetBrandingTheme(tenantId: string) {
  return prisma.branding.upsert({
    where: { tenantId },
    create: { tenantId, ...THEME_DEFAULTS },
    update: THEME_DEFAULTS,
  });
}

/**
 * Generate CSS variables from branding
 * Used by frontend to inject dynamic styles
 */
export function generateBrandingCss(branding: any): string {
  const css = `
:root {
  --color-primary: ${branding.primaryColor};
  --color-secondary: ${branding.secondaryColor};
  --color-accent: ${branding.accentColor};
  --font-family: "${branding.fontFamily}", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  ${branding.fontUrl ? `--font-url: url('${branding.fontUrl}');` : ""}
}

@font-face {
  ${branding.fontUrl ? `src: url('${branding.fontUrl}');` : ""}
  font-family: "${branding.fontFamily}";
}

body {
  font-family: var(--font-family);
}

${branding.customCss || ""}
  `.trim();

  return css;
}

/**
 * Delete all branding data (reset to defaults)
 */
export async function deleteBranding(tenantId: string): Promise<void> {
  await prisma.branding.delete({
    where: { tenantId },
  });
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

function isValidColor(color: string): boolean {
  // Check for valid hex color (#RRGGBB or #RGB)
  return /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/.test(color);
}

function isValidUrl(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}
