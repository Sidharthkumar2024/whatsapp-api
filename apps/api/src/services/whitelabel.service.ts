import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, DomainPortalType, DomainStatus, ErrorCodes, TenantType, WalletTransactionDirection, WalletTransactionType, WalletType } from "@nexaflow/shared";
import { assertUnmanagedHostname } from "../lib/resellerManagedHost";
import { logAudit } from "./audit.service";
import { buildDomainRecords, normalizeDomain, paidWhiteLabelSetupAvailable } from "./domain.service";
import { partnerCommerceTransaction } from "./partnerCommerceTransaction";
import { payTierFeeInTransaction, tierFeeStatus } from "./partnerProgram.service";
import { assertPartnerFirstTermPaid, firstTermPaymentSelect } from "./partnerFirstTerm.service";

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
  logoUrl?: string | null;
  logoSquareUrl?: string | null;
  faviconUrl?: string | null;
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

interface SetupPayment {
  tierId: string;
  amountPaise: number;
  termMonths: number;
}

interface SetupPaymentRequest {
  quote: SetupPayment;
  userId: string;
  ipAddress?: string;
  userAgent?: string;
}

type SetupPaymentReceipt = Awaited<ReturnType<typeof payTierFeeInTransaction>> & { replayed: boolean };

function replaySetupPayment(
  transaction: { id: string; amountCredits: number; metadata: string | null },
  quote: SetupPayment,
  paidUntil: Date | null,
  now: Date,
): SetupPaymentReceipt {
  let terms: { tierId?: string; termMonths?: number; paidUntil?: string } | null = null;
  try {
    terms = JSON.parse(transaction.metadata ?? "null");
  } catch {
    // A receipt without readable terms cannot authorize a repeat debit.
  }
  if (!paidUntil || paidUntil <= now || terms?.paidUntil !== paidUntil.toISOString() ||
    terms?.tierId !== quote.tierId || terms.termMonths !== quote.termMonths || transaction.amountCredits !== quote.amountPaise) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This setup payment was already used. Refresh your plan, or renew from Partner plan if the term has expired.");
  }
  return { paidUntil, chargedPaise: transaction.amountCredits, walletTransactionId: transaction.id, replayed: true };
}

/** Save the brand and reserve its exact customer hostname together. */
export async function prepareWhiteLabelSetup(
  tenantId: string,
  hostname: string,
  branding: SetupBranding,
  now = new Date(),
  paymentRequest?: SetupPaymentRequest,
) {
  const domain = normalizeDomain(hostname);
  assertUnmanagedHostname(domain);
  if (paymentRequest && !paidWhiteLabelSetupAvailable()) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Wallet checkout for a branded portal is unavailable while platform domain setup is pending.");
  }
  const run = () => partnerCommerceTransaction(async (tx) => {
    const partner = await tx.tenant.findFirst({
      where: { id: tenantId, type: TenantType.WHITE_LABEL },
      select: {
        id: true,
        status: true,
        domainAsleepSince: true,
        partnerTierSince: true,
        ...firstTermPaymentSelect,
        partnerTier: { select: { id: true, name: true, whiteLabel: true, isActive: true, feePaise: true, termMonths: true } },
      },
    });
    if (!partner || partner.status !== "ACTIVE") {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active partner workspace is required.");
    }
    if (partner.partnerTier && (!partner.partnerTier.whiteLabel || !partner.partnerTier.isActive)) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Your partner plan does not include white-label setup.");
    }
    const tier = partner.partnerTier;
    const quote = paymentRequest?.quote;
    if (quote && (!tier || tier.id !== quote.tierId || tier.feePaise <= 0 ||
      tier.feePaise !== quote.amountPaise || tier.termMonths !== quote.termMonths)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The partner plan fee or term changed. Refresh your plan before paying.");
    }
    if (!paymentRequest) assertPartnerFirstTermPaid(partner);
    const fee = tierFeeStatus(tier, partner.partnerTierPaidUntil, now, partner.partnerTierSince);
    if (fee.overdue && !paymentRequest) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Pay the overdue fee from Partner plan to continue.");
    }

    const existing = await tx.domain.findUnique({ where: { domain } });
    if (existing && (existing.tenantId !== tenantId || existing.portalType !== DomainPortalType.CUSTOMER)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This hostname is already connected.");
    }
    if (existing?.status === DomainStatus.SUSPENDED) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Reactivate this hostname from Manage domains first.");
    }

    let payment: SetupPaymentReceipt | undefined;
    // The ledger survives domain deletion, so a delayed submission for the
    // same hostname cannot pay another term after the original one expires.
    const paymentReference = `${tenantId}:setup:${domain}`;
    if (quote) {
      const previous = await tx.walletTransaction.findFirst({
        where: {
          tenantId, wallet: { type: WalletType.PARTNER_CREDIT },
          type: WalletTransactionType.PARTNER_TIER_FEE, direction: WalletTransactionDirection.DEBIT,
          referenceType: "partner_tier_fee", referenceId: paymentReference,
        },
        select: { id: true, amountCredits: true, metadata: true },
      });
      if (previous) payment = replaySetupPayment(previous, quote, partner.partnerTierPaidUntil, now);
      else if (partner.partnerTierPaidUntil && partner.partnerTierPaidUntil > now) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Your tier already has an active paid term. Refresh your plan and continue setup without paying.");
      }
    }

    const savedDomain = existing ?? await tx.domain.create({
      data: { tenantId, ...buildDomainRecords(domain, DomainPortalType.CUSTOMER) },
    });
    const savedBranding = await tx.branding.upsert({
      where: { tenantId },
      create: { tenantId, ...THEME_DEFAULTS, ...branding },
      update: branding,
    });
    // The setup form can start a term. Renewing an active term remains a
    // separate operation from Partner plan, even when renewal is available.
    if (paymentRequest && !payment) {
      const { userId, ipAddress, userAgent } = paymentRequest;
      payment = { ...await payTierFeeInTransaction(tx, partner, userId, now, paymentReference), replayed: false };
      await logAudit({
        tenantId, userId, ipAddress, userAgent,
        action: "UPDATE", resource: "PartnerTierFee", resourceId: tenantId,
        newValues: { ...payment, tierId: paymentRequest.quote.tierId, domainId: savedDomain.id },
      }, tx);
    }
    return { domain: savedDomain, branding: savedBranding, created: !existing, asleep: Boolean(partner.domainAsleepSince), payment };
  });

  try {
    return await run();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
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
      // null clears the picture; undefined keeps it.
      logoUrl: input.logoUrl,
      logoSquareUrl: input.logoSquareUrl,
      faviconUrl: input.faviconUrl,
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
  // Values saved before the stricter checks still must not break out of the CSS.
  const color = (value: string, fallback: string) => (isValidColor(value ?? "") ? value : fallback);
  const font = String(branding.fontFamily ?? "").replace(/[^\p{L}\p{N} ,_'-]/gu, "").trim() || THEME_DEFAULTS.fontFamily;
  const fontUrl = branding.fontUrl && isValidUrl(branding.fontUrl)
    ? new URL(branding.fontUrl).href.replace(/['()\\]/g, encodeCssUrlCharacter) : null;
  const css = `
:root {
  --color-primary: ${color(branding.primaryColor, THEME_DEFAULTS.primaryColor)};
  --color-secondary: ${color(branding.secondaryColor, THEME_DEFAULTS.secondaryColor)};
  --color-accent: ${color(branding.accentColor, THEME_DEFAULTS.accentColor)};
  --font-family: "${font}", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  ${fontUrl ? `--font-url: url('${fontUrl}');` : ""}
}

${fontUrl ? `@font-face {
  src: url('${fontUrl}');
  font-family: "${font}";
}` : ""}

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
  await prisma.branding.deleteMany({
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

function encodeCssUrlCharacter(character: string): string {
  return `%${character.charCodeAt(0).toString(16).toUpperCase()}`;
}

function isValidUrl(url: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
