import type { IntegrationProvider } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { resolveZohoCrmApiOrigin } from "../lib/zohoDomains";

// One small client per CRM (ADR-132). A push finds the person first, so the
// same customer is updated instead of being added again on every edit.

export interface ContactForSync {
  /** Local contact id. With it the CRM record id is remembered. */
  id?: string;
  name: string;
  phoneNumber: string;
  email?: string | null;
}

export interface RemoteContact {
  remoteId: string;
  name: string;
  phoneNumber: string;
  email: string | null;
  remoteUpdatedAt: Date | null;
}

export interface CrmCredential { token: string; config: unknown }

export interface CrmPage { contacts: RemoteContact[]; next: string | null }

interface CrmClient {
  /** Creates or updates one person and returns the CRM's record id. */
  push(credential: CrmCredential, contact: ContactForSync, remoteId: string | null): Promise<string | null>;
  page(credential: CrmCredential, cursor: string | null, since: Date | null): Promise<CrmPage>;
}

export class CrmHttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const HUBSPOT_BASE = process.env.HUBSPOT_API_BASE_URL ?? "https://api.hubapi.com";
const SALESFORCE_VERSION = "v60.0";

/** Split a display name into first / last for CRMs that want both. */
export function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: parts[0] };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

export function normalizedRemotePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[^\d+]/g, "").replace(/^\+/, "");
  return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
}

/**
 * A contact's own phone number, or null. Web chat, Instagram and WhatsApp
 * username contacts carry an internal key here, which is not a phone.
 */
export function syncablePhone(value: string): string | null {
  return /^\+?[1-9]\d{6,14}$/.test(value) ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function date(value: unknown): Date | null {
  const parsed = typeof value === "string" ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
}
function fullName(...parts: unknown[]) {
  return parts.map(text).filter(Boolean).join(" ");
}

async function call(name: string, url: string, init: RequestInit): Promise<Record<string, any>> {
  const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(20_000) });
  if (response.status === 204 || response.status === 304) return {};
  const raw = await response.text().catch(() => "");
  if (!response.ok) throw new CrmHttpError(response.status, `${name} ${response.status}: ${raw.slice(0, 200)}`);
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}

/** An API origin saved from the CRM's own sign-in, checked against its domain. */
export function crmOrigin(raw: unknown, suffix: ".pipedrive.com" | ".salesforce.com", name: string): string {
  try {
    const url = new URL(String(raw));
    if (url.protocol === "https:" && !url.port && !url.username && !url.password && url.pathname === "/" &&
        !url.search && !url.hash && url.hostname.endsWith(suffix)) return url.origin;
  } catch { /* reported below */ }
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Reconnect ${name}: its account address is missing or not recognised.`);
}

/** Updates the remembered record; falls back to find-or-create if it was deleted. */
async function updateOr(remoteId: string | null, update: (id: string) => Promise<unknown>, otherwise: () => Promise<string | null>) {
  if (!remoteId) return otherwise();
  try {
    await update(remoteId);
    return remoteId;
  } catch (error) {
    if (error instanceof CrmHttpError && error.status === 404) return otherwise();
    throw error;
  }
}

// --- HubSpot ------------------------------------------------------------

export function buildHubspotPayload(c: ContactForSync) {
  const { first, last } = splitName(c.name);
  const properties: Record<string, string> = {};
  const phone = syncablePhone(c.phoneNumber);
  if (phone) properties.phone = phone;
  if (first) properties.firstname = first;
  if (last) properties.lastname = last;
  if (c.email) properties.email = c.email;
  return { properties };
}

const HUBSPOT_PROPERTIES = ["firstname", "lastname", "phone", "email", "lastmodifieddate"];

const hubspot: CrmClient = {
  async push({ token }, c, remoteId) {
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
    const base = `${HUBSPOT_BASE}/crm/v3/objects/contacts`;
    const body = JSON.stringify(buildHubspotPayload(c));
    const update = (id: string) => call("HubSpot", `${base}/${encodeURIComponent(id)}`, { method: "PATCH", headers, body });
    return updateOr(remoteId, update, async () => {
      // HubSpot itself only spots a repeated email, never a repeated phone.
      const phone = syncablePhone(c.phoneNumber);
      if (phone) {
        const found = await call("HubSpot", `${base}/search`, { method: "POST", headers, body: JSON.stringify({
          filterGroups: [{ filters: [{ propertyName: "phone", operator: "EQ", value: phone }] }], properties: ["phone"], limit: 1,
        }) });
        const id = text(found.results?.[0]?.id);
        if (id) { await update(id); return id; }
      }
      try {
        return text((await call("HubSpot", base, { method: "POST", headers, body })).id);
      } catch (error) {
        const existing = error instanceof CrmHttpError && error.status === 409 ? /Existing ID:\s*(\d+)/i.exec(error.message)?.[1] : null;
        if (!existing) throw error;
        await update(existing);
        return existing;
      }
    });
  },
  async page({ token }, cursor, since) {
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
    const base = `${HUBSPOT_BASE}/crm/v3/objects/contacts`;
    const body = since
      ? await call("HubSpot", `${base}/search`, { method: "POST", headers, body: JSON.stringify({
          filterGroups: [{ filters: [{ propertyName: "lastmodifieddate", operator: "GTE", value: String(since.getTime()) }] }],
          sorts: [{ propertyName: "lastmodifieddate", direction: "ASCENDING" }],
          properties: HUBSPOT_PROPERTIES, limit: 100, ...(cursor ? { after: cursor } : {}),
        }) })
      : await call("HubSpot", `${base}?limit=100&properties=${HUBSPOT_PROPERTIES.join(",")}${cursor ? `&after=${encodeURIComponent(cursor)}` : ""}`, { headers });
    return {
      next: text(body.paging?.next?.after),
      contacts: (body.results ?? []).flatMap((item: any) => {
        const p = item.properties ?? {};
        const phoneNumber = normalizedRemotePhone(p.phone);
        if (!item.id || !phoneNumber) return [];
        return [{ remoteId: String(item.id), name: fullName(p.firstname, p.lastname) || phoneNumber, phoneNumber, email: text(p.email), remoteUpdatedAt: date(p.lastmodifieddate) }];
      }),
    };
  },
};

// --- Zoho CRM -----------------------------------------------------------

export function buildZohoPayload(c: ContactForSync) {
  const { first, last } = splitName(c.name);
  const phone = syncablePhone(c.phoneNumber);
  // Zoho requires Last_Name; fall back to the phone when a name is blank.
  const record: Record<string, string> = { Last_Name: last || first || phone || c.email || "WhatsApp contact" };
  if (phone) record.Phone = phone;
  if (first) record.First_Name = first;
  if (c.email) record.Email = c.email;
  // Upsert de-dupes on phone (email too when present).
  const duplicate_check_fields = [...(c.email ? ["Email"] : []), ...(phone ? ["Phone"] : [])];
  return { data: [record], duplicate_check_fields };
}

function zohoOrigin(config: unknown): string {
  const cfg = (config ?? {}) as Record<string, unknown>;
  return resolveZohoCrmApiOrigin(
    typeof cfg.apiDomain === "string" ? cfg.apiDomain : undefined,
    typeof cfg.accountsUrl === "string" ? cfg.accountsUrl : undefined,
  );
}

const zoho: CrmClient = {
  async push({ token, config }, c) {
    const body = await call("Zoho", `${zohoOrigin(config)}/crm/v2/Contacts/upsert`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Zoho-oauthtoken ${token}` },
      body: JSON.stringify(buildZohoPayload(c)),
    });
    // Zoho answers 200 even when it refuses the record.
    const row = body.data?.[0];
    if (row?.status === "error") throw new CrmHttpError(422, `Zoho: ${text(row.message) ?? "the contact was refused"}`);
    return text(row?.details?.id);
  },
  async page({ token, config }, cursor, since) {
    const page = Number(cursor ?? 1);
    const body = await call("Zoho", `${zohoOrigin(config)}/crm/v2/Contacts?per_page=200&page=${page}&fields=id,First_Name,Last_Name,Phone,Mobile,Email,Modified_Time`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}`, ...(since ? { "If-Modified-Since": since.toISOString().replace(/\.\d+Z$/, "+00:00") } : {}) },
    });
    return {
      next: body.info?.more_records === true ? String(page + 1) : null,
      contacts: (body.data ?? []).flatMap((item: any) => {
        const phoneNumber = normalizedRemotePhone(item.Phone) ?? normalizedRemotePhone(item.Mobile);
        if (!text(item.id) || !phoneNumber) return [];
        return [{ remoteId: item.id, name: fullName(item.First_Name, item.Last_Name) || phoneNumber, phoneNumber, email: text(item.Email), remoteUpdatedAt: date(item.Modified_Time) }];
      }),
    };
  },
};

// --- Pipedrive ----------------------------------------------------------

const pipedriveBase = (config: unknown) => `${crmOrigin((config as any)?.apiDomain, ".pipedrive.com", "Pipedrive")}/api/v2/persons`;

export function buildPipedrivePayload(c: ContactForSync) {
  const phone = syncablePhone(c.phoneNumber);
  return {
    name: c.name.trim() || phone || c.email || "WhatsApp contact",
    ...(phone ? { phones: [{ value: phone, primary: true, label: "mobile" }] } : {}),
    ...(c.email ? { emails: [{ value: c.email, primary: true, label: "work" }] } : {}),
  };
}

const primary = (list: unknown): unknown[] => Array.isArray(list)
  ? [...list].sort((a, b) => Number(Boolean(b?.primary)) - Number(Boolean(a?.primary))).map((entry) => entry?.value)
  : [];

const pipedrive: CrmClient = {
  async push({ token, config }, c, remoteId) {
    const base = pipedriveBase(config);
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
    const payload = buildPipedrivePayload(c);
    // Phones and emails are whole lists, so an update sends only the name and
    // leaves other numbers saved in Pipedrive alone.
    const update = (id: string) => call("Pipedrive", `${base}/${encodeURIComponent(id)}`, { method: "PATCH", headers, body: JSON.stringify({ name: payload.name }) });
    return updateOr(remoteId, update, async () => {
      const phone = syncablePhone(c.phoneNumber);
      const term = phone ?? c.email;
      if (term) {
        const params = new URLSearchParams({ term, fields: phone ? "phone" : "email", exact_match: "true", limit: "1" });
        const found = await call("Pipedrive", `${base}/search?${params}`, { headers });
        const id = found.data?.items?.[0]?.item?.id;
        if (id) { await update(String(id)); return String(id); }
      }
      const created = await call("Pipedrive", base, { method: "POST", headers, body: JSON.stringify(payload) });
      return created.data?.id ? String(created.data.id) : null;
    });
  },
  async page({ token, config }, cursor, since) {
    const params = new URLSearchParams({ limit: "500", sort_by: since ? "update_time" : "id", sort_direction: "asc" });
    if (cursor) params.set("cursor", cursor);
    if (since) params.set("updated_since", since.toISOString().replace(/\.\d+Z$/, "Z"));
    const body = await call("Pipedrive", `${pipedriveBase(config)}?${params}`, { headers: { Authorization: `Bearer ${token}` } });
    return {
      next: text(body.additional_data?.next_cursor),
      contacts: (body.data ?? []).flatMap((item: any) => {
        const phoneNumber = primary(item.phones).map(normalizedRemotePhone).find(Boolean);
        if (!item.id || !phoneNumber) return [];
        return [{ remoteId: String(item.id), name: text(item.name) ?? phoneNumber, phoneNumber, email: text(primary(item.emails)[0]), remoteUpdatedAt: date(item.update_time) }];
      }),
    };
  },
};

// --- Salesforce ---------------------------------------------------------

const salesforceOrigin = (config: unknown) => crmOrigin((config as any)?.apiDomain, ".salesforce.com", "Salesforce");
/** A string literal for SOQL: only the characters it treats specially are escaped. */
export const soqlString = (value: string) => `'${value.replace(/[\\']/g, (ch) => `\\${ch}`)}'`;

export function buildSalesforcePayload(c: ContactForSync) {
  const { first, last } = splitName(c.name);
  const phone = syncablePhone(c.phoneNumber);
  return {
    LastName: (last || first || phone || c.email || "WhatsApp contact").slice(0, 80),
    ...(first && first !== last ? { FirstName: first.slice(0, 40) } : {}),
    ...(phone ? { MobilePhone: phone } : {}),
    ...(c.email ? { Email: c.email } : {}),
  };
}

const salesforce: CrmClient = {
  async push({ token, config }, c, remoteId) {
    const origin = salesforceOrigin(config);
    const base = `${origin}/services/data/${SALESFORCE_VERSION}/sobjects/Contact`;
    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
    const body = JSON.stringify(buildSalesforcePayload(c));
    const update = (id: string) => call("Salesforce", `${base}/${encodeURIComponent(id)}`, { method: "PATCH", headers, body });
    return updateOr(remoteId, update, async () => {
      const phone = syncablePhone(c.phoneNumber);
      const where = phone ? `MobilePhone = ${soqlString(phone)} OR Phone = ${soqlString(phone)}` : c.email ? `Email = ${soqlString(c.email)}` : null;
      if (where) {
        const found = await call("Salesforce", `${origin}/services/data/${SALESFORCE_VERSION}/query?q=${encodeURIComponent(`SELECT Id FROM Contact WHERE ${where} LIMIT 1`)}`, { headers });
        const id = text(found.records?.[0]?.Id);
        if (id) { await update(id); return id; }
      }
      return text((await call("Salesforce", base, { method: "POST", headers, body })).id);
    });
  },
  async page({ token, config }, cursor, since) {
    const origin = salesforceOrigin(config);
    const soql = `SELECT Id, Name, Phone, MobilePhone, Email, LastModifiedDate FROM Contact${since ? ` WHERE LastModifiedDate >= ${since.toISOString()}` : ""} ORDER BY LastModifiedDate ASC`;
    const path = cursor ?? `/services/data/${SALESFORCE_VERSION}/query?q=${encodeURIComponent(soql)}`;
    if (!path.startsWith("/services/data/")) throw new CrmHttpError(400, "Salesforce returned an unexpected next page.");
    const body = await call("Salesforce", `${origin}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    return {
      next: text(body.nextRecordsUrl),
      contacts: (body.records ?? []).flatMap((item: any) => {
        const phoneNumber = normalizedRemotePhone(item.MobilePhone) ?? normalizedRemotePhone(item.Phone);
        if (!text(item.Id) || !phoneNumber) return [];
        return [{ remoteId: item.Id, name: text(item.Name) ?? phoneNumber, phoneNumber, email: text(item.Email), remoteUpdatedAt: date(item.LastModifiedDate) }];
      }),
    };
  },
};

export const CRM_CLIENTS: Partial<Record<IntegrationProvider, CrmClient>> = {
  HUBSPOT: hubspot,
  ZOHO_CRM: zoho,
  PIPEDRIVE: pipedrive,
  SALESFORCE: salesforce,
};
