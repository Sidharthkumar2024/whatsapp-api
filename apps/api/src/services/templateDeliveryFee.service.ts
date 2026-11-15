import { prisma } from "@nexaflow/db";
import { TemplateStatus } from "@nexaflow/shared";
import { parseVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";

export const TEMPLATE_DELIVERY_FEE_IN_PAISA = 8;
const CALLBACK_PREFIX = "nexa-template-fee:v1:";
const ELIGIBLE_CATEGORIES = ["MARKETING", "UTILITY", "AUTHENTICATION"];

export type TemplateDeliveryFeeSource = "MANUAL" | "PUBLIC_API" | "CAMPAIGN";

export function templateDeliveryFeeEnabled(): boolean {
  return process.env.WHATSAPP_TEMPLATE_PLATFORM_FEE_ENABLED === "true";
}

interface PrepareTemplateDeliveryFeeInput {
  tenantId: string;
  phoneNumberId: string;
  accessToken: string;
  templateId?: string | null;
  source?: TemplateDeliveryFeeSource;
}

export async function prepareTemplateDeliveryFee({
  tenantId,
  phoneNumberId,
  accessToken,
  templateId,
  source,
}: PrepareTemplateDeliveryFeeInput): Promise<string | undefined> {
  if (!templateDeliveryFeeEnabled() ||
      !tenantId || !phoneNumberId || !accessToken || !templateId ||
      (source !== "MANUAL" && source !== "PUBLIC_API" && source !== "CAMPAIGN")) {
    return undefined;
  }

  return prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { wabaId: true, wabaPhoneNumber: true, wabaAccessToken: true, metaBusinessId: true },
    });
    if (!tenant?.wabaId || tenant.wabaPhoneNumber !== phoneNumberId ||
        !parseVerifiedMetaBusinessId(tenant.metaBusinessId) ||
        decryptTokenIfNeeded(tenant.wabaAccessToken) !== accessToken) {
      return undefined;
    }

    const template = await tx.whatsAppTemplate.findFirst({
      where: {
        id: templateId,
        tenantId,
        status: TemplateStatus.APPROVED,
        metaTemplateId: { not: null },
        category: { in: ELIGIBLE_CATEGORIES },
      },
      select: { category: true, metaTemplateId: true },
    });
    if (!template?.metaTemplateId?.trim()) return undefined;

    const assessment = await tx.templateDeliveryFee.create({
      data: {
        tenantId,
        wabaId: tenant.wabaId,
        phoneNumberId,
        templateCategory: template.category,
        source,
        amountInPaisa: TEMPLATE_DELIVERY_FEE_IN_PAISA,
      },
      select: { id: true },
    });
    return `${CALLBACK_PREFIX}${assessment.id}`;
  }, { isolationLevel: "Serializable" });
}

interface ConfirmTemplateDeliveryFeeInput {
  wabaId?: string | null;
  phoneNumberId?: string | null;
  metaMessageId?: string | null;
  callbackData?: string | null;
  status?: string | null;
  eventAt: Date;
}

/** Called only for signature-verified Meta statuses. Pending sends remain confirmable after opt-out. */
export async function confirmTemplateDeliveryFee({
  wabaId,
  phoneNumberId,
  metaMessageId,
  callbackData,
  status,
  eventAt,
}: ConfirmTemplateDeliveryFeeInput): Promise<void> {
  const normalizedStatus = typeof status === "string" ? status.toLowerCase() : undefined;
  if ((normalizedStatus !== "delivered" && normalizedStatus !== "read") ||
      !wabaId || !phoneNumberId || typeof metaMessageId !== "string" || !metaMessageId.trim() ||
      typeof callbackData !== "string" || !callbackData.startsWith(CALLBACK_PREFIX) ||
      !(eventAt instanceof Date) || !Number.isFinite(eventAt.getTime())) return;

  const id = callbackData.slice(CALLBACK_PREFIX.length);
  if (!/^c[a-z0-9]{24}$/.test(id)) return;

  try {
    await prisma.templateDeliveryFee.updateMany({
      where: { id, wabaId, phoneNumberId, metaMessageId: null, deliveredAt: null, settledAt: null },
      data: { metaMessageId, deliveredAt: eventAt },
    });
  } catch (error) {
    // The unique Meta message ID also prevents a second pending row being assessed for a duplicate receipt.
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return;
    throw error;
  }
}
