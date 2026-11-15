import { prisma } from "@nexaflow/db";
import { parseVerifiedMetaBusinessId } from "../../lib/metaDirectBilling";
import { META_GRAPH_BASE } from "../../lib/metaGraph";
import { decryptTokenIfNeeded } from "../../lib/tokenCrypto";

const verifiedSender = Symbol("verified Meta Marketing Messages sender");

export interface NativeGifSender {
  readonly [verifiedSender]: string;
  readonly tenantId: string;
  readonly phoneNumberId: string;
}

export async function getNativeGifSender(
  tenantId: string,
  sender?: { phoneNumberId?: string; accessToken?: string },
): Promise<NativeGifSender | null> {
  if (process.env.META_NATIVE_GIF_ENABLED !== "true") return null;

  try {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { metaBusinessId: true, wabaId: true, wabaPhoneNumber: true, wabaAccessToken: true },
    });
    if (!tenant?.wabaId || !tenant.wabaPhoneNumber || !tenant.wabaAccessToken || !parseVerifiedMetaBusinessId(tenant.metaBusinessId)) return null;

    const phoneNumberId = tenant.wabaPhoneNumber;
    const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
    if (!accessToken || (sender && (sender.phoneNumberId !== phoneNumberId || sender.accessToken !== accessToken))) return null;

    const query = new URLSearchParams({ fields: "marketing_messages_onboarding_status,marketing_messages_lite_api_status" });
    const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(tenant.wabaId)}?${query}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;

    const status = await response.json() as {
      id?: string;
      marketing_messages_onboarding_status?: string;
      marketing_messages_lite_api_status?: string;
    };
    if (status.id !== tenant.wabaId || ![status.marketing_messages_onboarding_status, status.marketing_messages_lite_api_status].includes("ONBOARDED")) return null;

    return Object.freeze({ [verifiedSender]: accessToken, tenantId, phoneNumberId });
  } catch {
    return null;
  }
}

export async function canUseNativeGifTemplates(
  tenantId: string,
  sender?: { phoneNumberId?: string; accessToken?: string },
): Promise<boolean> {
  return (await getNativeGifSender(tenantId, sender)) !== null;
}

export function isNativeGifSender(
  proof: NativeGifSender | null | undefined,
  sender: { phoneNumberId: string; accessToken: string },
): proof is NativeGifSender {
  return process.env.META_NATIVE_GIF_ENABLED === "true" && proof != null &&
    proof[verifiedSender] === sender.accessToken && proof.phoneNumberId === sender.phoneNumberId;
}

export function hasGifTemplateHeader(components?: Array<Record<string, unknown>>): boolean {
  return components?.some((component) =>
    String(component.type).toLowerCase() === "header" && Array.isArray(component.parameters) &&
    component.parameters.some((parameter) => String(parameter?.type).toLowerCase() === "gif"),
  ) ?? false;
}
