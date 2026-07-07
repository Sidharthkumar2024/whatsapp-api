import {
  prisma,
  IntegrationProvider,
  IntegrationStatus,
  SecretScope,
} from "@nexaflow/db";
import { resolveSecretValue } from "./secretVault.service";

// =====================================================================
// Native CRM contact sync (T-039). Pushes NexaFlow contacts into a
// connected HubSpot or Zoho CRM. Runs off the same Integration + Secret
// Vault plumbing as the other connectors: the CRM API token lives as an
// encrypted vault secret referenced by Integration.secretId; non-secret
// config (Zoho API domain) lives on Integration.config.
//
// Sync is one-way (NexaFlow → CRM, upsert by phone/email). Inbound pull
// and Zoho OAuth refresh-token rotation are follow-ups; today Zoho uses
// the stored access token as-is (document that in the connector UI).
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
      body: JSON.stringify(buildHubspotPayload(c)),
    });
    // 409 = a contact with this email already exists — treat as already synced.
    if (res.ok || res.status === 409) return { ok: true };
    const body = await res.text().catch(() => "");
    return { ok: false, error: `HubSpot ${res.status}: ${body.slice(0, 200)}` };
  } catch (err) {
    return { ok: false, error: `HubSpot request failed: ${(err as Error).message}` };
  }
}

export async function pushToZoho(
  apiDomain: string,
  token: string,
  c: ContactForSync,
): Promise<PushResult> {
  try {
    const base = apiDomain.replace(/\/$/, "");
    const res = await fetch(`${base}/crm/v2/Contacts/upsert`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Zoho-oauthtoken ${token}`,
      },
      body: JSON.stringify(buildZohoPayload(c)),
    });
    if (res.ok) return { ok: true };
    const body = await res.text().catch(() => "");
    return { ok: false, error: `Zoho ${res.status}: ${body.slice(0, 200)}` };
  } catch (err) {
    return { ok: false, error: `Zoho request failed: ${(err as Error).message}` };
  }
}

// --- Orchestration ------------------------------------------------------

function zohoApiDomain(config: unknown): string {
  const cfg = (config ?? {}) as Record<string, unknown>;
  const d = typeof cfg.apiDomain === "string" ? cfg.apiDomain.trim() : "";
  return d || "https://www.zohoapis.com";
}

async function pushOne(
  tenantId: string,
  integration: {
    id: string;
    provider: IntegrationProvider;
    secretId: string | null;
    config: unknown;
  },
  contact: ContactForSync,
): Promise<PushResult> {
  const token = await resolveSecretValue(
    { scope: SecretScope.CUSTOMER, tenantId },
    integration.secretId,
  );
  if (!token) return { ok: false, error: "No API token in the linked vault secret." };

  if (integration.provider === IntegrationProvider.HUBSPOT) {
    return pushToHubspot(token, contact);
  }
  return pushToZoho(zohoApiDomain(integration.config), token, contact);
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
    select: { id: true, provider: true, secretId: true, config: true },
  });

  const results = [];
  for (const integ of integrations) {
    const r = await pushOne(tenantId, integ, contact);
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
    select: { id: true, provider: true, secretId: true, config: true, status: true },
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
  for (const c of contacts) {
    const r = await pushOne(tenantId, integ, c);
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
