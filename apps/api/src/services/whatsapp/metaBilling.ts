import { prisma } from "@nexaflow/db";
import { parseVerifiedMetaBusinessId } from "../../lib/metaDirectBilling";
import { decryptTokenIfNeeded } from "../../lib/tokenCrypto";

export interface WhatsAppMessageBilling {
  /** Set server-side for the exact sender used for this message. */
  metaBillingDirect?: boolean;
}

export async function resolveWhatsAppMessageBilling(
  tenantId: string,
  sender: { phoneNumberId?: string; accessToken?: string } | undefined,
): Promise<{ metaBillingDirect: boolean }> {
  if (!sender?.phoneNumberId || !sender.accessToken) {
    return { metaBillingDirect: false };
  }

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      metaBusinessId: true,
      wabaId: true,
      wabaPhoneNumber: true,
      wabaAccessToken: true,
    },
  });
  const metaBillingDirect = Boolean(
    tenant?.wabaId &&
      parseVerifiedMetaBusinessId(tenant.metaBusinessId) &&
      tenant.wabaPhoneNumber === sender.phoneNumberId &&
      tenant.wabaAccessToken &&
      decryptTokenIfNeeded(tenant.wabaAccessToken) === sender.accessToken,
  );
  return { metaBillingDirect };
}
