import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../../lib/metaGraph";

interface MetaPhone {
  id: string;
  display_phone_number?: string;
  verified_name?: string;
}

/** Verify that this credential can access the phone and, when supplied, its WABA. */
export async function verifyMetaWhatsAppPhone({ phoneNumberId, wabaId, accessToken }: {
  phoneNumberId: string;
  wabaId?: string | null;
  accessToken: string;
}): Promise<MetaPhone> {
  const fields = "id,display_phone_number,verified_name";
  const headers = { Authorization: `Bearer ${accessToken}` };
  const signal = AbortSignal.timeout(10000);

  async function read<T>(url: string): Promise<T | null> {
    const response = await fetch(url, { headers, signal }).catch(() => null);
    if (!response || response.status === 429 || response.status >= 500) {
      throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Meta phone verification is unavailable. Try again shortly.");
    }
    return response.ok ? (await response.json().catch(() => null)) as T | null : null;
  }

  if (!wabaId) {
    const query = new URLSearchParams({ fields });
    const phone = await read<MetaPhone>(`${META_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}?${query}`);
    if (phone?.id === phoneNumberId) return phone;
  } else {
    const url = `${META_GRAPH_BASE}/${encodeURIComponent(wabaId)}/phone_numbers`;
    const query = new URLSearchParams({ fields, limit: "100" });
    for (let page = 0; page < 20; page += 1) {
      const result = await read<{
        data?: MetaPhone[];
        paging?: { next?: string; cursors?: { after?: string } };
      }>(`${url}?${query}`);
      if (!Array.isArray(result?.data)) break;
      const phone = result.data.find((number) => number?.id === phoneNumberId);
      if (phone) return phone;
      const cursor = result.paging?.cursors?.after;
      if (!result.paging?.next || !cursor || cursor === query.get("after")) break;
      query.set("after", cursor);
    }
  }

  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Meta could not verify access to the selected WhatsApp phone number.");
}
