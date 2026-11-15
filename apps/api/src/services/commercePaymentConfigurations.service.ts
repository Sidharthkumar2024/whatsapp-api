import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { resolveSendIdentity } from "./wabaNumber.service";
import { verifyMetaWhatsAppPhone } from "./whatsapp/metaPhoneAccess";

type PaymentProvider = "razorpay" | "payu";
type PaymentStatus = "active" | "needs_connecting" | "needs_testing" | "unknown";

interface PaymentConfiguration {
  provider: PaymentProvider;
  name: string;
  status: PaymentStatus;
}

function configurationStatus(value: unknown): PaymentStatus {
  if (typeof value !== "string") return "unknown";
  const status = value.trim().toLowerCase();
  return status === "active" || status === "needs_connecting" || status === "needs_testing" ? status : "unknown";
}

interface MetaConfiguration {
  configuration_name?: unknown;
  provider_name?: unknown;
  status?: unknown;
}

interface MetaPage {
  data?: MetaConfiguration[];
  error?: { code?: number };
  paging?: { next?: string; cursors?: { after?: string } };
}

const maxPages = 20;

function unavailable() {
  return new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Meta could not return payment configurations. Check the selected WhatsApp account in WhatsApp Manager, then try again.");
}

export async function listMetaPaymentConfigurations(tenantId: string, numberId: string) {
  const number = await prisma.wabaNumber.findFirst({
    where: { tenantId, id: numberId },
    select: { phoneNumberId: true, wabaId: true, status: true },
  });
  if (!number) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp number not found.");
  if (number.status !== "ACTIVE" || !number.wabaId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Select an active WhatsApp number linked to a WhatsApp Business Account.");
  }
  const identity = await resolveSendIdentity(tenantId, numberId);
  if (!identity || identity.phoneNumberId !== number.phoneNumberId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Refresh the selected WhatsApp number’s Meta connection before checking payment configurations.");
  }
  await verifyMetaWhatsAppPhone({ ...identity, wabaId: number.wabaId });

  const endpoint = `${META_GRAPH_BASE}/${encodeURIComponent(number.wabaId)}/payment_configurations`;
  const query = new URLSearchParams({ limit: "100" });
  const headers = { Authorization: `Bearer ${identity.accessToken}` };
  const signal = AbortSignal.timeout(10_000);
  const configurations: PaymentConfiguration[] = [];
  const cursors = new Set<string>();
  for (let page = 0; page < maxPages; page += 1) {
    const response = await fetch(`${endpoint}?${query}`, { headers, signal, redirect: "error" }).catch(() => null);
    const data = await response?.json().catch(() => null) as MetaPage | null | undefined;
    if (response?.status === 401 || response?.status === 403 || [10, 190, 200].includes(data?.error?.code ?? 0)) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Meta did not grant access to payment configurations for this WhatsApp account. Check the account in WhatsApp Manager or refresh its connection.");
    }
    if (!response?.ok || data?.error || !Array.isArray(data?.data)) throw unavailable();
    for (const row of data.data) {
      const provider = typeof row?.provider_name === "string" ? row.provider_name.trim().toLowerCase() : null;
      if (!provider) throw unavailable();
      if (provider !== "razorpay" && provider !== "payu") continue;
      const name = typeof row.configuration_name === "string" ? row.configuration_name.trim() : "";
      if (!name || name.length > 120) throw unavailable();
      configurations.push({ provider, name, status: configurationStatus(row.status) });
    }
    if (!data.paging?.next) return { configurations };
    const cursor = data.paging.cursors?.after;
    if (!cursor || cursors.has(cursor)) throw unavailable();
    cursors.add(cursor);
    query.set("after", cursor);
  }
  throw unavailable();
}
