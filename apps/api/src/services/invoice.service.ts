// ============================================================================
// Invoice service (Claude FINAL §4, slice 9)
//
// Auto-creates an Invoice row when a wallet recharge succeeds, so
// customers have something to download / hand to their finance team.
// Invoice numbers use a platform-wide monthly sequence. The render template
// is snapshotted when issued, so later styling changes only affect new invoices.
// ============================================================================

import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  prisma,
  type Invoice,
  type Prisma,
  type PaymentOrder,
  type RechargeRequest,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  invoicePdfPath,
  invoicePdfPublicUrl,
} from "../lib/invoiceStorage";
import { renderInvoicePdf } from "./invoicePdfRenderer.service";
import { logAudit, type AuditInput } from "./audit.service";

// ---- Pure helpers (unit-tested) -------------------------------------------

/**
 * Returns the YYMM portion of an invoice number for a given date.
 * UTC-anchored so the same recharge generates the same prefix
 * regardless of the server's timezone.
 */
export function formatInvoiceMonthPrefix(date: Date): string {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${yy}${mm}`;
}

/**
 * Builds the final invoice number from a month prefix + a sequence
 * number. seq is zero-padded to 4 digits so lexicographic order
 * matches numeric order through 9999.
 */
export function buildInvoiceNumber(monthPrefix: string, seq: number): string {
  if (!Number.isInteger(seq) || seq < 1) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invoice sequence must be a positive integer.",
    );
  }
  if (!/^\d{4}$/.test(monthPrefix)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invoice month prefix must be 4 digits (YYMM).",
    );
  }
  return `INV-${monthPrefix}-${String(seq).padStart(4, "0")}`;
}

/**
 * Computes the next sequence number given existing invoice numbers in a month.
 *
 * Robust to weird existing numbers: only "INV-YYMM-NNNN"-shaped
 * numbers contribute; anything else is ignored.
 */
export function nextInvoiceSequence(args: {
  monthPrefix: string;
  existingNumbers: ReadonlyArray<string>;
}): number {
  let maxSeq = 0;
  const prefix = `INV-${args.monthPrefix}-`;
  for (const num of args.existingNumbers) {
    if (!num.startsWith(prefix)) continue;
    const tail = num.slice(prefix.length);
    const parsed = Number.parseInt(tail, 10);
    if (Number.isInteger(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return maxSeq + 1;
}

// ---- DB layer -------------------------------------------------------------

const PLATFORM_SETTING_ID = "platform";
const INVOICE_TEMPLATE_DEFAULTS = {
  issuerName: "Nexadly Technologies Private Limited",
  footerText: "Questions about this invoice? Contact Nexadly support.",
  // Registered office and company number, as on the Certificate of Incorporation.
  issuerAddress: "D-13, Kh. No. 62/10/1, Nangli Vihar, Nangloi, New Delhi, West Delhi, Delhi 110041",
  issuerCin: "U62099DC2026PTC476986",
  issuerGstin: "",
};

export interface InvoiceTemplate {
  issuerName: string;
  footerText: string;
  /** Absent on invoices a partner issues in their own name. */
  issuerAddress?: string;
  issuerCin?: string;
  issuerGstin?: string;
}

const INVOICE_TEMPLATE_SELECT = {
  invoiceIssuerName: true, invoiceFooterText: true, invoiceIssuerAddress: true, invoiceIssuerCin: true, invoiceIssuerGstin: true,
} as const;

function invoiceTemplateView(settings: Prisma.PlatformSettingGetPayload<{ select: typeof INVOICE_TEMPLATE_SELECT }> | null) {
  return {
    issuerName: settings?.invoiceIssuerName ?? INVOICE_TEMPLATE_DEFAULTS.issuerName,
    footerText: settings?.invoiceFooterText ?? INVOICE_TEMPLATE_DEFAULTS.footerText,
    issuerAddress: settings?.invoiceIssuerAddress ?? INVOICE_TEMPLATE_DEFAULTS.issuerAddress,
    issuerCin: settings?.invoiceIssuerCin ?? INVOICE_TEMPLATE_DEFAULTS.issuerCin,
    issuerGstin: settings?.invoiceIssuerGstin ?? INVOICE_TEMPLATE_DEFAULTS.issuerGstin,
  };
}

async function readInvoiceTemplate(client: Pick<Prisma.TransactionClient, "platformSetting"> = prisma): Promise<InvoiceTemplate> {
  return invoiceTemplateView(await client.platformSetting.findUnique({
    where: { id: PLATFORM_SETTING_ID }, select: INVOICE_TEMPLATE_SELECT,
  }));
}

export async function getInvoiceTemplate(): Promise<InvoiceTemplate> {
  return readInvoiceTemplate();
}

export async function updateInvoiceTemplate(input: Partial<InvoiceTemplate>, actor: Pick<AuditInput, "tenantId" | "userId" | "ipAddress" | "userAgent">): Promise<InvoiceTemplate> {
  const settings = {
    ...(input.issuerName !== undefined ? { invoiceIssuerName: input.issuerName } : {}),
    ...(input.footerText !== undefined ? { invoiceFooterText: input.footerText } : {}),
    ...(input.issuerAddress !== undefined ? { invoiceIssuerAddress: input.issuerAddress } : {}),
    ...(input.issuerCin !== undefined ? { invoiceIssuerCin: input.issuerCin } : {}),
    ...(input.issuerGstin !== undefined ? { invoiceIssuerGstin: input.issuerGstin } : {}),
  };
  return prisma.$transaction(async (tx) => {
    const saved = await tx.platformSetting.upsert({
      where: { id: PLATFORM_SETTING_ID },
      create: { id: PLATFORM_SETTING_ID, ...settings },
      update: settings,
      select: INVOICE_TEMPLATE_SELECT,
    });
    await logAudit({ ...actor, action: "UPDATE", resource: "InvoiceTemplate", resourceId: PLATFORM_SETTING_ID, newValues: input }, tx);
    return invoiceTemplateView(saved);
  });
}

export async function renderInvoiceTemplatePreview(): Promise<Buffer> {
  const template = await getInvoiceTemplate();
  const now = new Date();
  return renderInvoicePdf({
    ...template,
    tenantName: "Example workspace",
    preview: true,
    invoice: {
      tenantId: "sample", invoiceNumber: "PREVIEW", createdAt: now, paidAt: now,
      paymentOrderId: "sample-payment", rechargeRequestId: null, autoRechargeTransactionId: null, subscriptionId: null,
      amountInPaisa: 50000, subtotalInPaisa: 50000, taxInPaisa: 0, currency: "INR",
    },
  });
}

const invoiceSourceName = {
  paymentOrderId: "payment_order",
  rechargeRequestId: "recharge_request",
  autoRechargeTransactionId: "auto_recharge",
  planCheckoutId: "plan_checkout",
  blueTickOrderId: "blue_tick_order",
  partnerAndroidOrderId: "partner_android_order",
};

type InvoiceSourceField = keyof typeof invoiceSourceName;
type InvoiceSource = { [Field in InvoiceSourceField]: Record<Field, string> }[InvoiceSourceField];
type InvoicePlanUpgrade = { planPriceInPaisa: number; creditInPaisa: number };

interface PaidInvoiceInput {
  tenantId: string;
  amount: number;
  currency: string;
  paidAt: Date;
  source: InvoiceSource;
  subscriptionId?: string | null;
  subtotal?: number;
  tax?: number;
  template?: InvoiceTemplate;
  planUpgrade?: InvoicePlanUpgrade;
  planDisplayName?: string;
}

async function writePaidInvoice(tx: Prisma.TransactionClient, input: PaidInvoiceInput): Promise<{ invoice: Invoice; created: boolean }> {
  const { tenantId, amount, currency, paidAt, source, subscriptionId, subtotal = amount, tax = 0 } = input;
  const monthPrefix = formatInvoiceMonthPrefix(new Date());
  // Invoice numbers are globally unique. A transaction lock protects allocation
  // across workspaces, and a source lock protects replays across month boundaries.
  const [sourceField, sourceId] = Object.entries(source)[0] as [InvoiceSourceField, string];
  const sourceKey = `${sourceField}:${sourceId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`invoice-source:${sourceKey}`}, 0))`;
  const existing = await tx.invoice.findFirst({ where: { tenantId, ...source } });
  if (existing) return { invoice: existing, created: false };
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`invoice-month:${monthPrefix}`}, 0))`;
  const pattern = `^INV-${monthPrefix}-([0-9]{1,12})$`;
  const [row] = await tx.$queryRaw<Array<{ seq: bigint }>>`
    SELECT COALESCE(MAX(SUBSTRING("invoiceNumber" FROM ${pattern})::bigint), 0) AS seq
    FROM "Invoice"
    WHERE "invoiceNumber" LIKE ${`INV-${monthPrefix}-%`}
  `;
  const invoiceNumber = buildInvoiceNumber(monthPrefix, Number(row?.seq ?? 0) + 1);
  const [template, tenant, billingProfile] = await Promise.all([
    input.template ?? readInvoiceTemplate(tx),
    tx.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    tx.customerInvoiceProfile.findUnique({ where: { tenantId }, select: { gstin: true } }),
  ]);

  const invoice = await tx.invoice.create({
    data: {
      tenantId, invoiceNumber, subscriptionId, amountInPaisa: amount, subtotalInPaisa: subtotal, taxInPaisa: tax,
      currency, status: "paid", ...source, dueAt: paidAt, paidAt,
      renderSnapshot: { ...template, tenantName: tenant?.name ?? null, gstin: billingProfile?.gstin ?? null,
        ...(input.planUpgrade ? { planUpgrade: input.planUpgrade } : {}),
        ...(input.planDisplayName ? { planDisplayName: input.planDisplayName } : {}) },
    },
  });
  await tx.invoiceCurrency.create({
    data: {
      invoiceId: invoice.id, tenantId, invoiceCurrency: currency, amountMinor: amount,
      subtotalMinor: subtotal, taxMinor: tax, displayCurrency: currency,
      exchangeRateMicros: 1_000_000n, displayAmountMinor: amount,
      source: invoiceSourceName[sourceField],
      snapshotJson: {
        paymentOrderId: "paymentOrderId" in source ? source.paymentOrderId : null,
        rechargeRequestId: "rechargeRequestId" in source ? source.rechargeRequestId : null,
        autoRechargeTransactionId: "autoRechargeTransactionId" in source ? source.autoRechargeTransactionId : null,
        ...("planCheckoutId" in source ? { planCheckoutId: source.planCheckoutId } : {}),
        ...("blueTickOrderId" in source ? { blueTickOrderId: source.blueTickOrderId } : {}),
        ...("partnerAndroidOrderId" in source ? { partnerAndroidOrderId: source.partnerAndroidOrderId } : {}),
        ...(input.planUpgrade ? { planUpgrade: input.planUpgrade } : {}),
      },
    },
  });
  return { invoice, created: true };
}

async function createPaidInvoice(input: PaidInvoiceInput): Promise<Invoice> {
  const { invoice, created } = await prisma.$transaction((tx) => writePaidInvoice(tx, input));
  if (created) {
    void generateAndStoreInvoicePdf(invoice).catch((error) => {
      console.warn("[invoice] could not store PDF", invoice.id, error instanceof Error ? error.name : "UnknownError");
    });
  }
  return invoice;
}

/** Issue in the caller's verified payment/subscription transaction. PDFs render on download. */
export async function createInvoiceForPlanCheckout(tx: Prisma.TransactionClient, input: {
  planCheckoutId: string;
  tenantId: string;
  subscriptionId: string | null;
  amountInPaisa: number;
  subtotalInPaisa: number;
  taxInPaisa: number;
  planPriceInPaisa?: number | null;
  creditInPaisa?: number;
  currency: string;
  paidAt: Date;
}): Promise<Invoice> {
  const { planCheckoutId, tenantId, subscriptionId, amountInPaisa, subtotalInPaisa, taxInPaisa, currency, paidAt } = input;
  if (currency !== "INR" || ![amountInPaisa, subtotalInPaisa, taxInPaisa].every(Number.isInteger) ||
      subtotalInPaisa <= 0 || taxInPaisa < 0 || amountInPaisa > 2_147_483_647 ||
      amountInPaisa !== subtotalInPaisa + taxInPaisa || !Number.isFinite(paidAt.getTime())) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The verified plan payment totals are invalid.");
  }
  const { planPriceInPaisa, creditInPaisa = 0 } = input;
  if (!Number.isInteger(creditInPaisa) || creditInPaisa < 0 || (planPriceInPaisa == null
    ? creditInPaisa !== 0 : planPriceInPaisa !== subtotalInPaisa + creditInPaisa || planPriceInPaisa > 2_147_483_647)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The verified plan credit is invalid.");
  }
  const { invoice } = await writePaidInvoice(tx, {
    tenantId, subscriptionId, amount: amountInPaisa, subtotal: subtotalInPaisa, tax: taxInPaisa,
    currency, paidAt, source: { planCheckoutId },
    planUpgrade: planPriceInPaisa == null ? undefined : { planPriceInPaisa, creditInPaisa },
  });
  return invoice;
}

/** Issue the add-on invoice in the verified payment transaction. */
export async function createInvoiceForBlueTickOrder(tx: Prisma.TransactionClient, input: {
  id: string; tenantId: string; amountInPaisa: number; subtotalInPaisa: number; taxInPaisa: number; paidAt: Date;
}): Promise<Invoice> {
  const { id, tenantId, amountInPaisa, subtotalInPaisa, taxInPaisa, paidAt } = input;
  const { invoice } = await writePaidInvoice(tx, {
    tenantId, amount: amountInPaisa, subtotal: subtotalInPaisa, tax: taxInPaisa,
    currency: "INR", paidAt, source: { blueTickOrderId: id },
  });
  return invoice;
}

/** Record the standalone Android APK purchase in the verified payment transaction. */

/** Record the standalone Android APK purchase in the verified payment transaction. */
export async function createInvoiceForPartnerAndroidOrder(tx: Prisma.TransactionClient, input: {
  id: string; tenantId: string; amountPaise: number; subtotalPaise: number; taxPaise: number; paidAt: Date;
}): Promise<Invoice> {
  const { id, tenantId, amountPaise, subtotalPaise, taxPaise, paidAt } = input;
  const { invoice } = await writePaidInvoice(tx, {
    tenantId, amount: amountPaise, subtotal: subtotalPaise, tax: taxPaise,
    currency: "INR", paidAt, source: { partnerAndroidOrderId: id },
  });
  return invoice;
}

/** Retail invoices belong to the collecting partner, never to the platform. */
export async function createInvoiceForPartnerRetailCheckout(tx: Prisma.TransactionClient, input: {
  id: string; tenantId: string; partnerTenantId: string; subscriptionId: string | null;
  planDisplayName?: string | null;
  amountInPaisa: number; subtotalInPaisa: number; taxInPaisa: number; currency: string;
  paidAt: Date; issuerName: string;
}): Promise<Invoice> {
  if (input.currency !== "INR" || !input.issuerName.trim() ||
      ![input.amountInPaisa, input.subtotalInPaisa, input.taxInPaisa].every(Number.isInteger) ||
      input.subtotalInPaisa <= 0 || input.taxInPaisa < 0 || input.amountInPaisa > 2_147_483_647 ||
      input.amountInPaisa !== input.subtotalInPaisa + input.taxInPaisa) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The verified merchant payment totals are invalid.");
  }
  const { invoice } = await writePaidInvoice(tx, {
    tenantId: input.tenantId, subscriptionId: input.subscriptionId, amount: input.amountInPaisa,
    subtotal: input.subtotalInPaisa, tax: input.taxInPaisa, currency: input.currency, paidAt: input.paidAt,
    source: { planCheckoutId: `partner-retail:${input.id}` },
    planDisplayName: input.planDisplayName ?? undefined,
    template: { issuerName: input.issuerName.trim(), footerText: "Payment collected by your service provider. Contact the issuer for payment and tax enquiries." },
  });
  return invoice;
}

export async function createInvoiceForPaymentOrder(
  order: Pick<PaymentOrder, "id" | "tenantId" | "amount" | "currency" | "paidAt" | "status" | "ledgerTransactionId">,
): Promise<Invoice> {
  if (order.status !== "SUCCEEDED" || !order.ledgerTransactionId || !order.paidAt || order.amount <= 0) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "A captured, credited payment is required to issue an invoice.");
  }
  return createPaidInvoice({ ...order, paidAt: order.paidAt, source: { paymentOrderId: order.id } });
}

export async function createInvoiceForPartnerWalletTopUp(tx: Prisma.TransactionClient, input: {
  id: string; tenantId: string; amount: number; paidAt: Date;
}): Promise<Invoice> {
  const { id, tenantId, amount, paidAt } = input;
  const { invoice } = await writePaidInvoice(tx, {
    tenantId, amount, paidAt, currency: "INR", source: { paymentOrderId: id },
  });
  return invoice;
}

export async function createInvoiceForRechargeRequest(
  request: Pick<RechargeRequest, "id" | "tenantId" | "amount" | "currency" | "approvedAt" | "status" | "ledgerTransactionId">,
): Promise<Invoice> {
  if (request.status !== "APPROVED" || !request.ledgerTransactionId || !request.approvedAt || request.amount <= 0) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "An approved, credited bank transfer is required to issue an invoice.");
  }
  return createPaidInvoice({ ...request, paidAt: request.approvedAt, source: { rechargeRequestId: request.id } });
}

export async function createInvoiceForAutoRecharge(tenantId: string, transactionId: string): Promise<Invoice> {
  const transaction = await prisma.walletTransaction.findFirst({
    where: {
      id: transactionId, tenantId, type: "AUTO_RECHARGE", direction: "CREDIT", referenceType: "AutoRecharge",
      referenceId: { not: null }, amountCredits: { gt: 0 },
    },
    select: { metadata: true, createdAt: true },
  });
  const details = readAutoRechargeInvoiceMetadata(transaction?.metadata ?? null);
  if (!transaction || !details) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "A credited automatic recharge with recorded capture details is required to issue an invoice.");
  }
  return createPaidInvoice({ ...details, tenantId, paidAt: transaction.createdAt, source: { autoRechargeTransactionId: transactionId } });
}

function readAutoRechargeInvoiceMetadata(metadata: string | null): { amount: number; currency: string } | null {
  try {
    const details = metadata ? JSON.parse(metadata)?.autoRechargeInvoice : null;
    const amount = details?.amount;
    const currency = details?.currency;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 2_147_483_647 || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
    if (!["razorpay", "stripe"].includes(details?.provider)) return null;
    return { amount, currency };
  } catch { return null; }
}

function invoiceRenderOptions(invoice: Invoice) {
  const snapshot = invoice.renderSnapshot;
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return {};
  const upgrade = snapshot.planUpgrade;
  const planUpgrade = upgrade && typeof upgrade === "object" && !Array.isArray(upgrade) &&
    typeof upgrade.planPriceInPaisa === "number" && typeof upgrade.creditInPaisa === "number"
    ? { planPriceInPaisa: upgrade.planPriceInPaisa, creditInPaisa: upgrade.creditInPaisa } : undefined;
  return {
    issuerName: typeof snapshot.issuerName === "string" ? snapshot.issuerName : undefined,
    footerText: typeof snapshot.footerText === "string" ? snapshot.footerText : undefined,
    issuerAddress: typeof snapshot.issuerAddress === "string" ? snapshot.issuerAddress : undefined,
    issuerCin: typeof snapshot.issuerCin === "string" ? snapshot.issuerCin : undefined,
    issuerGstin: typeof snapshot.issuerGstin === "string" ? snapshot.issuerGstin : undefined,
    tenantName: typeof snapshot.tenantName === "string" ? snapshot.tenantName : undefined,
    gstin: typeof snapshot.gstin === "string" ? snapshot.gstin : undefined,
    planDisplayName: typeof snapshot.planDisplayName === "string" ? snapshot.planDisplayName : undefined,
    planUpgrade,
  };
}

async function storeInvoicePdf(filePath: string, bytes: Buffer) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, bytes);
    await fs.rename(temporary, filePath);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
  }
}

export async function generateAndStoreInvoicePdf(invoice: Invoice): Promise<Invoice> {
  const filePath = invoicePdfPath({ tenantId: invoice.tenantId, invoiceId: invoice.id });
  await storeInvoicePdf(filePath, await renderInvoicePdf({ invoice, ...invoiceRenderOptions(invoice) }));
  return prisma.invoice.update({
    where: { id: invoice.id },
    data: { pdfUrl: invoicePdfPublicUrl(invoice.id) },
  });
}

/** Load the original file, or re-render from the immutable issuance snapshot. */
export async function loadInvoicePdfBytes(invoice: Invoice): Promise<Buffer> {
  const filePath = invoicePdfPath({ tenantId: invoice.tenantId, invoiceId: invoice.id });
  try {
    return await fs.readFile(filePath);
  } catch {
    const buffer = await renderInvoicePdf({ invoice, ...invoiceRenderOptions(invoice) });
    await storeInvoicePdf(filePath, buffer).catch(() => undefined);
    return buffer;
  }
}

export async function listInvoicesForTenant(args: {
  tenantId: string;
  limit?: number;
}): Promise<Invoice[]> {
  return prisma.invoice.findMany({
    where: { tenantId: args.tenantId },
    orderBy: { createdAt: "desc" },
    take: Math.min(args.limit ?? 100, 200),
  });
}

/** Recover invoice writes that failed after the paid source and wallet credit committed. */
export async function reconcilePaidPurchaseInvoices(): Promise<number> {
  type SourceRow = { id: string; tenantId: string; amount: number; currency: string; paidAt: Date; source: "payment" | "recharge" | "auto" };
  const sources = await prisma.$queryRaw<SourceRow[]>`
    SELECT purchases.* FROM (
      SELECT p.id, p."tenantId", p.amount, p.currency, p."paidAt", 'payment' AS source
      FROM "PaymentOrder" p JOIN "WalletTransaction" w ON w.id = p."ledgerTransactionId"
        AND w."tenantId" = p."tenantId" AND w."walletId" = p."walletId"
        AND w."referenceType" = 'payment_order' AND w."referenceId" = p.id AND w.direction = 'CREDIT'
      WHERE p.status = 'SUCCEEDED' AND p."paidAt" IS NOT NULL AND p.amount > 0
        AND NOT EXISTS (SELECT 1 FROM "Invoice" i WHERE i."paymentOrderId" = p.id AND i."tenantId" = p."tenantId")
      UNION ALL
      SELECT r.id, r."tenantId", r.amount, r.currency, r."approvedAt" AS "paidAt", 'recharge' AS source
      FROM "RechargeRequest" r JOIN "WalletTransaction" w ON w.id = r."ledgerTransactionId"
        AND w."tenantId" = r."tenantId" AND w."referenceType" = 'recharge_request' AND w."referenceId" = r.id AND w.direction = 'CREDIT'
      WHERE r.status = 'APPROVED' AND r."approvedAt" IS NOT NULL AND r.amount > 0
        AND NOT EXISTS (SELECT 1 FROM "Invoice" i WHERE i."rechargeRequestId" = r.id AND i."tenantId" = r."tenantId")
      UNION ALL
      SELECT w.id, w."tenantId", 0, '', w."createdAt", 'auto' AS source FROM "WalletTransaction" w
      WHERE w.type = 'AUTO_RECHARGE' AND w.direction = 'CREDIT' AND w."referenceType" = 'AutoRecharge'
        AND w."referenceId" IS NOT NULL AND w."amountCredits" > 0 AND w.metadata LIKE '%"autoRechargeInvoice"%'
        AND NOT EXISTS (SELECT 1 FROM "Invoice" i WHERE i."autoRechargeTransactionId" = w.id AND i."tenantId" = w."tenantId")
    ) purchases ORDER BY purchases."paidAt", purchases.id LIMIT 100
  `;
  let reconciled = 0;
  for (const row of sources) {
    try {
      if (row.source === "auto") await createInvoiceForAutoRecharge(row.tenantId, row.id);
      else await createPaidInvoice({ ...row, source: row.source === "payment" ? { paymentOrderId: row.id } : { rechargeRequestId: row.id } });
      reconciled++;
    } catch (error) {
      console.warn("[invoice] could not recover purchase invoice", row.id, error instanceof Error ? error.name : "UnknownError");
    }
  }
  return reconciled;
}
