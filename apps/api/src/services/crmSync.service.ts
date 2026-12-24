import { prisma, IntegrationProvider, IntegrationStatus } from "@nexaflow/db";
import { getConnectorCredential } from "./integrationCredential.service";
import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";
import { CRM_CLIENTS, syncablePhone, type ContactForSync, type CrmCredential, type RemoteContact } from "./crmClients";

export { buildHubspotPayload, buildZohoPayload, splitName, type ContactForSync } from "./crmClients";

// =====================================================================
// CRM contact sync (T-039, ADR-132): HubSpot, Zoho CRM, Pipedrive and
// Salesforce. Credentials live in the Secret Vault and are refreshed by the
// shared resolver. The CRM record id of each contact is remembered in
// IntegrationObjectLink, so an edit updates that record.
// =====================================================================

export const CRM_PROVIDERS = Object.keys(CRM_CLIENTS) as IntegrationProvider[];

/** Pages read in one import, so a very large CRM cannot run for hours. */
const MAX_IMPORT_PAGES = 50;

export function isCrmProvider(p: IntegrationProvider): boolean {
  return CRM_PROVIDERS.includes(p);
}

export interface PushResult {
  ok: boolean;
  /** Nothing to send: the contact has neither a phone number nor an email. */
  skipped?: boolean;
  error?: string;
}

async function push(tenantId: string, integrationId: string, provider: IntegrationProvider, credential: CrmCredential, contact: ContactForSync): Promise<PushResult> {
  if (!syncablePhone(contact.phoneNumber) && !contact.email) return { ok: true, skipped: true };
  try {
    const link = contact.id ? await prisma.integrationObjectLink.findFirst({
      where: { tenantId, integrationId, objectType: "CONTACT", localId: contact.id }, select: { remoteId: true },
    }) : null;
    const remoteId = await CRM_CLIENTS[provider]!.push(credential, contact, link?.remoteId ?? null);
    if (contact.id && remoteId && remoteId !== link?.remoteId) await saveLink(tenantId, integrationId, contact.id, remoteId, null);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message.slice(0, 300) : "The CRM refused this contact." };
  }
}

/** One CRM record belongs to one contact, and the other way round. */
async function saveLink(tenantId: string, integrationId: string, localId: string, remoteId: string, remoteUpdatedAt: Date | null) {
  await prisma.integrationObjectLink.deleteMany({
    where: { tenantId, integrationId, objectType: "CONTACT", localId, remoteId: { not: remoteId } },
  });
  await prisma.integrationObjectLink.upsert({
    where: { integrationId_objectType_remoteId: { integrationId, objectType: "CONTACT", remoteId } },
    create: { tenantId, integrationId, objectType: "CONTACT", localId, remoteId, remoteUpdatedAt },
    update: { localId, ...(remoteUpdatedAt ? { remoteUpdatedAt } : {}) },
  });
}

/**
 * Push one contact to every connected CRM. Fire-and-forget from contact
 * create/update — never throws. The integration's error shows sync health.
 */
export async function syncContactToCrms(
  tenantId: string,
  contact: ContactForSync,
): Promise<{ integrationId: string; provider: IntegrationProvider; ok: boolean }[]> {
  const results: { integrationId: string; provider: IntegrationProvider; ok: boolean }[] = [];
  try {
    const integrations = await prisma.integration.findMany({
      where: { tenantId, status: IntegrationStatus.CONNECTED, provider: { in: CRM_PROVIDERS } },
      select: { id: true, provider: true },
    });
    for (const integ of integrations) {
      let r: PushResult;
      try {
        r = await push(tenantId, integ.id, integ.provider, await getConnectorCredential(tenantId, integ.id), contact);
      } catch (error) {
        r = { ok: false, error: error instanceof Error ? error.message : "CRM credential resolution failed." };
      }
      if (!r.skipped) await prisma.integration.update({
        where: { id: integ.id },
        data: { lastSyncedAt: new Date(), error: r.ok ? null : r.error ?? "sync failed" },
      });
      results.push({ integrationId: integ.id, provider: integ.provider, ok: r.ok });
    }
  } catch (error) {
    console.error("[crm-sync]", error instanceof Error ? error.message : error);
  }
  return results;
}

/**
 * Bulk-push the tenant's contacts to one CRM. A manual export sends the
 * newest contacts; a scheduled one only those changed since the last run.
 */
export async function syncAllContactsToCrm(
  tenantId: string,
  integrationId: string,
  options: { limit?: number; since?: Date | null } = {},
): Promise<{ total: number; synced: number; skipped: number; failed: number }> {
  const integ = await prisma.integration.findFirst({
    where: { id: integrationId, tenantId },
    select: { id: true, provider: true },
  });
  if (!integ || !isCrmProvider(integ.provider)) return { total: 0, synced: 0, skipped: 0, failed: 0 };

  const contacts = await prisma.contact.findMany({
    where: { tenantId, ...(options.since ? { updatedAt: { gte: options.since } } : {}) },
    select: { id: true, name: true, phoneNumber: true, email: true },
    take: Math.min(Math.max(options.limit ?? 500, 1), 2000),
    orderBy: options.since ? { updatedAt: "asc" } : { createdAt: "desc" },
  });

  let synced = 0;
  let skipped = 0;
  let failed = 0;
  let lastError: string | undefined;
  const credential = contacts.length ? await getConnectorCredential(tenantId, integrationId) : null;
  for (const c of contacts) {
    await assertOwnedIntegrationDispatchAllowed(tenantId, integrationId, integ.provider);
    const r = await push(tenantId, integ.id, integ.provider, credential!, c);
    if (r.skipped) skipped += 1;
    else if (r.ok) synced += 1;
    else {
      failed += 1;
      lastError = r.error;
    }
  }

  await prisma.integration.update({
    where: { id: integ.id },
    data: { lastSyncedAt: new Date(), error: failed > 0 ? lastError ?? `${failed} contacts failed` : null },
  });
  return { total: contacts.length, synced, skipped, failed };
}

async function saveRemote(tenantId: string, integrationId: string, provider: IntegrationProvider, item: RemoteContact): Promise<"created" | "updated" | "skipped"> {
  const existing = await prisma.contact.findUnique({
    where: { tenantId_phoneNumber: { tenantId, phoneNumber: item.phoneNumber } },
    select: { id: true, name: true, email: true },
  });
  if (!existing) {
    const contact = await prisma.contact.create({
      data: { tenantId, phoneNumber: item.phoneNumber, name: item.name, email: item.email, tags: [], source: provider },
      select: { id: true },
    });
    await saveLink(tenantId, integrationId, contact.id, item.remoteId, item.remoteUpdatedAt);
    return "created";
  }
  const link = await prisma.integrationObjectLink.findFirst({
    where: { tenantId, integrationId, objectType: "CONTACT", remoteId: item.remoteId }, select: { remoteUpdatedAt: true },
  });
  // Seen before and unchanged there: a name edited here must stay.
  if (link?.remoteUpdatedAt && item.remoteUpdatedAt && link.remoteUpdatedAt >= item.remoteUpdatedAt) return "skipped";
  // A CRM record without a name must not replace a real one with a number.
  const name = item.name !== item.phoneNumber && item.name !== existing.name ? item.name : null;
  const email = item.email && item.email !== existing.email ? item.email : null;
  // Writing only real changes keeps the two sides from updating each other forever.
  if (name || email) await prisma.contact.update({ where: { id: existing.id }, data: { ...(name ? { name } : {}), ...(email ? { email } : {}) } });
  await saveLink(tenantId, integrationId, existing.id, item.remoteId, item.remoteUpdatedAt);
  return name || email ? "updated" : "skipped";
}

export async function pullContactsFromCrm(
  tenantId: string,
  integrationId: string,
  since: Date | null = null,
): Promise<{ total: number; created: number; updated: number; skipped: number; failed: number; more: boolean }> {
  const integration = await prisma.integration.findFirst({
    where: { id: integrationId, tenantId, provider: { in: CRM_PROVIDERS } },
    select: { id: true, provider: true },
  });
  if (!integration) throw new Error("CRM integration not found.");
  const credential = await getConnectorCredential(tenantId, integrationId);
  const count = { total: 0, created: 0, updated: 0, skipped: 0, failed: 0 };
  let cursor: string | null = null;
  for (let page = 0; page < MAX_IMPORT_PAGES; page++) {
    if (page) await assertOwnedIntegrationDispatchAllowed(tenantId, integrationId, integration.provider);
    const result = await CRM_CLIENTS[integration.provider]!.page(credential, cursor, since);
    for (const item of result.contacts) {
      count.total += 1;
      try {
        count[await saveRemote(tenantId, integrationId, integration.provider, item)] += 1;
      } catch (error) {
        count.failed += 1;
        console.warn("[crm-sync] contact not imported:", error instanceof Error ? error.message.slice(0, 200) : error);
      }
    }
    cursor = result.next;
    if (!cursor) break;
  }
  return { ...count, more: Boolean(cursor) };
}
