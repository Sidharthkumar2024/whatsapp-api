import {
  prisma,
  IntegrationProvider,
  IntegrationStatus,
} from "@nexaflow/db";
import { resolveZohoCrmApiOrigin } from "../lib/zohoDomains";
import { getConnectorCredential } from "./integrationCredential.service";
import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";

// =====================================================================
// Native CRM contact sync (T-039). Pushes NexaFlow contacts into a
// connected HubSpot or Zoho CRM. Runs off the same Integration + Secret
// Vault plumbing as the other connectors: the CRM API token lives as an
// encrypted vault secret referenced by Integration.secretId; non-secret
// config (Zoho API domain) lives on Integration.config.
//
// OAuth connections use the shared credential resolver for contact pushes
// and pulls. Manual connections can still use their linked vault token.
// =====================================================================

/** Providers this service knows how to push to. */
export const CRM_PROVIDERS: IntegrationProvider[] = [
  IntegrationProvider.HUBSPOT,
  IntegrationProvider.ZOHO_CRM,
];

export function isCrmProvider(p: IntegrationProvider): boolean {
  return CRM_PROVIDERS.includes(p);
}

export interface ContactForSync {
  name: string;
  phoneNumber: string;
  email?: string | null;
}

/** Split a display name into first / last for CRMs that want both. */
export function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: parts[0] };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

// --- Pure payload builders (unit-tested) --------------------------------

export function buildHubspotPayload(c: ContactForSync) {
  const { first, last } = splitName(c.name);
  const properties: Record<string, string> = { phone: c.phoneNumber };
  if (first) properties.firstname = first;
  if (last) properties.lastname = last;
  if (c.email) properties.email = c.email;
  return { properties };
}

export function buildZohoPayload(c: ContactForSync) {
  const { first, last } = splitName(c.name);
  const record: Record<string, string> = {
    // Zoho requires Last_Name; fall back to the phone when a name is blank.
    Last_Name: last || first || c.phoneNumber,
    Phone: c.phoneNumber,
  };
  if (first) record.First_Name = first;
  if (c.email) record.Email = c.email;
  // Upsert de-dupes on phone (email too when present).
  const duplicate_check_fields = c.email ? ["Email", "Phone"] : ["Phone"];
  return { data: [record], duplicate_check_fields };
}

// --- HTTP adapters (error-handled; return a result, never throw) --------

export interface PushResult {
  ok: boolean;
  error?: string;
}

const HUBSPOT_BASE =
  process.env.HUBSPOT_API_BASE_URL ?? "https://api.hubapi.com";

export async function pushToHubspot(
  token: string,
  c: ContactForSync,
): Promise<PushResult> {
  try {
    const res = await fetch(`${HUBSPOT_BASE}/crm/v3/objects/contacts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(buildHubspotPayload(c)), signal: AbortSignal.timeout(20_000) });
    // 409 = a contact with this email already exists — treat as already synced.
    if (res.ok || res.status === 409) return { ok: true };
    const body = await res.text().catch(() => "");
    return { ok: false, error: `HubSpot ${res.status}: ${body.slice(0, 200)}` };
  } catch (err) {
    return { ok: false, error: `HubSpot request failed: ${(err as Error).message}` };
  }
}

async function pushToZoho(
  config: unknown,
  token: string,
  c: ContactForSync,
): Promise<PushResult> {
  try {
    const base = zohoApiOrigin(config);
    const res = await fetch(`${base}/crm/v2/Contacts/upsert`, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Zoho-oauthtoken ${token}`,
      },
      body: JSON.stringify(buildZohoPayload(c)), signal: AbortSignal.timeout(20_000) });
    if (res.ok) return { ok: true };
    const body = await res.text().catch(() => "");
    return { ok: false, error: `Zoho ${res.status}: ${body.slice(0, 200)}` };
  } catch (err) {
    return { ok: false, error: `Zoho request failed: ${(err as Error).message}` };
  }
}

// --- Orchestration ------------------------------------------------------

function zohoApiOrigin(config: unknown): string {
  const cfg = (config ?? {}) as Record<string, unknown>;
  return resolveZohoCrmApiOrigin(
    typeof cfg.apiDomain === "string" ? cfg.apiDomain : undefined,
    typeof cfg.accountsUrl === "string" ? cfg.accountsUrl : undefined,
  );
}

async function pushOne(
  tenantId: string,
  integrationId: string,
  contact: ContactForSync,
): Promise<PushResult> {
  try {
    const { provider, token, config } = await getConnectorCredential(tenantId, integrationId);
    return provider === IntegrationProvider.HUBSPOT
      ? pushToHubspot(token, contact)
      : pushToZoho(config, token, contact);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "CRM credential resolution failed.",
    };
  }
}

/**
 * Push one contact to every connected CRM. Fire-and-forget from contact
 * create/update — never throws. Updates each integration's lastSyncedAt /
 * error so the UI reflects sync health.
 */
export async function syncContactToCrms(
  tenantId: string,
  contact: ContactForSync,
): Promise<{ integrationId: string; provider: IntegrationProvider; ok: boolean }[]> {
  const integrations = await prisma.integration.findMany({
    where: {
      tenantId,
      status: IntegrationStatus.CONNECTED,
      provider: { in: CRM_PROVIDERS },
    },
    select: { id: true, provider: true },
  });

  const results = [];
  for (const integ of integrations) {
    const r = await pushOne(tenantId, integ.id, contact);
    await prisma.integration.update({
      where: { id: integ.id },
      data: {
        lastSyncedAt: new Date(),
        error: r.ok ? null : r.error ?? "sync failed",
      },
    });
    results.push({ integrationId: integ.id, provider: integ.provider, ok: r.ok });
  }
  return results;
}

/**
 * Bulk-push the tenant's contacts to a single CRM integration (manual
 * "Sync now"). Caps the batch so one call can't run unbounded.
 */
export async function syncAllContactsToCrm(
  tenantId: string,
  integrationId: string,
  limit = 500,
): Promise<{ total: number; synced: number; failed: number }> {
  const integ = await prisma.integration.findFirst({
    where: { id: integrationId, tenantId },
    select: { id: true, provider: true, authMethod: true },
  });
  if (!integ || !isCrmProvider(integ.provider)) {
    return { total: 0, synced: 0, failed: 0 };
  }

  const contacts = await prisma.contact.findMany({
    where: { tenantId },
    select: { name: true, phoneNumber: true, email: true },
    take: Math.min(Math.max(limit, 1), 2000),
    orderBy: { createdAt: "desc" },
  });

  let synced = 0;
  let failed = 0;
  let lastError: string | undefined;
  const credential = integ.authMethod === "OAUTH"
    ? await getConnectorCredential(tenantId, integrationId)
    : null;
  for (const c of contacts) {
    await assertOwnedIntegrationDispatchAllowed(tenantId, integrationId, integ.provider);
    const r = credential
      ? integ.provider === IntegrationProvider.HUBSPOT
        ? await pushToHubspot(credential.token, c)
        : await pushToZoho(credential.config, credential.token, c)
      : await pushOne(tenantId, integ.id, c);
    if (r.ok) synced += 1;
    else {
      failed += 1;
      lastError = r.error;
    }
  }

  await prisma.integration.update({
    where: { id: integ.id },
    data: {
      lastSyncedAt: new Date(),
      error: failed > 0 ? lastError ?? `${failed} contacts failed` : null,
    },
  });
  return { total: contacts.length, synced, failed };
}

interface RemoteContact {
  remoteId: string;
  name: string;
  phoneNumber: string;
  email: string | null;
  remoteUpdatedAt: Date | null;
}

function normalizedRemotePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[^\d+]/g, "").replace(/^\+/, "");
  return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
}

async function fetchHubspotContacts(token: string): Promise<RemoteContact[]> {
  const properties = "firstname,lastname,phone,email,lastmodifieddate";
  const response = await fetch(`${HUBSPOT_BASE}/crm/v3/objects/contacts?limit=100&properties=${properties}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({})) as {
    results?: Array<{ id?: string; properties?: Record<string, string | null> }>;
    message?: string;
  };
  if (!response.ok) throw new Error(`HubSpot ${response.status}: ${body.message ?? "contact pull failed"}`);
  return (body.results ?? []).flatMap((item) => {
    const properties = item.properties ?? {};
    const phoneNumber = normalizedRemotePhone(properties.phone);
    if (!item.id || !phoneNumber) return [];
    const name = [properties.firstname, properties.lastname].filter(Boolean).join(" ").trim();
    const modified = properties.lastmodifieddate ? new Date(properties.lastmodifieddate) : null;
    return [{
      remoteId: item.id,
      name: name || phoneNumber,
      phoneNumber,
      email: properties.email || null,
      remoteUpdatedAt: modified && !Number.isNaN(modified.getTime()) ? modified : null,
    }];
  });
}

async function fetchZohoContacts(
  config: unknown,
  token: string,
): Promise<RemoteContact[]> {
  const base = zohoApiOrigin(config);
  const fields = "id,First_Name,Last_Name,Phone,Email,Modified_Time";
  const response = await fetch(`${base}/crm/v2/Contacts?per_page=200&fields=${fields}`, {
    headers: { Authorization: `Zoho-oauthtoken ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({})) as {
    data?: Array<Record<string, unknown>>;
    message?: string;
  };
  if (!response.ok) throw new Error(`Zoho ${response.status}: ${body.message ?? "contact pull failed"}`);
  return (body.data ?? []).flatMap((item) => {
    const remoteId = typeof item.id === "string" ? item.id : "";
    const phoneNumber = normalizedRemotePhone(item.Phone);
    if (!remoteId || !phoneNumber) return [];
    const name = [item.First_Name, item.Last_Name].filter((value) => typeof value === "string" && value).join(" ").trim();
    const modified = typeof item.Modified_Time === "string" ? new Date(item.Modified_Time) : null;
    return [{
      remoteId,
      name: name || phoneNumber,
      phoneNumber,
      email: typeof item.Email === "string" ? item.Email : null,
      remoteUpdatedAt: modified && !Number.isNaN(modified.getTime()) ? modified : null,
    }];
  });
}

export async function pullContactsFromCrm(
  tenantId: string,
  integrationId: string,
): Promise<{ total: number; created: number; updated: number; skipped: number }> {
  const integration = await prisma.integration.findFirst({
    where: { id: integrationId, tenantId, provider: { in: CRM_PROVIDERS } },
    select: { id: true, provider: true },
  });
  if (!integration) throw new Error("CRM integration not found.");
  const credential = await getConnectorCredential(tenantId, integrationId);
  const remote = integration.provider === IntegrationProvider.HUBSPOT
    ? await fetchHubspotContacts(credential.token)
    : await fetchZohoContacts(credential.config, credential.token);
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const item of remote) {
    const existing = await prisma.contact.findUnique({
      where: { tenantId_phoneNumber: { tenantId, phoneNumber: item.phoneNumber } },
      select: { id: true },
    });
    const contact = existing
      ? await prisma.contact.update({
          where: { id: existing.id },
          data: { name: item.name, ...(item.email ? { email: item.email } : {}) },
          select: { id: true },
        })
      : await prisma.contact.create({
          data: {
            tenantId,
            phoneNumber: item.phoneNumber,
            name: item.name,
            email: item.email,
            tags: [],
            source: integration.provider,
          },
          select: { id: true },
        });
    if (existing) updated += 1;
    else created += 1;
    try {
      await prisma.integrationObjectLink.upsert({
        where: {
          integrationId_objectType_remoteId: {
            integrationId,
            objectType: "CONTACT",
            remoteId: item.remoteId,
          },
        },
        create: {
          tenantId,
          integrationId,
          objectType: "CONTACT",
          localId: contact.id,
          remoteId: item.remoteId,
          remoteUpdatedAt: item.remoteUpdatedAt,
        },
        update: { localId: contact.id, remoteUpdatedAt: item.remoteUpdatedAt },
      });
    } catch {
      skipped += 1;
    }
  }
  return { total: remote.length, created, updated, skipped };
}
