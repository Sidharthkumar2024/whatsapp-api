import { createHash } from "node:crypto";
import { Prisma, prisma } from "@nexaflow/db";
import { z } from "zod";
import { parseVerifiedMetaBusinessId } from "../lib/metaDirectBilling";

const metaId = z.string().regex(/^\d{1,32}$/);
const eventCode = z.string().regex(/^[A-Z][A-Z0-9_]{0,99}$/);
const seconds = z.number().int().positive().max(253402300799);
// Strip unknown fields rather than storing the raw callback. In particular,
// provider reasons/remediation strings and arbitrary credentials are not facts.
const valueSchema = z.object({
  event: eventCode,
  phone_number: z.string().regex(/^\d{5,16}$/).optional(),
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
  waba_info: z.object({
    waba_id: metaId,
    owner_business_id: metaId.optional(),
    partner_app_id: metaId.optional(),
  }).optional(),
  ban_info: z.object({ waba_ban_state: z.enum(["DISABLE", "REINSTATE", "SCHEDULE_FOR_DISABLE"]) }).optional(),
  partner_client_certification_info: z.object({
    client_business_id: metaId,
    status: z.enum(["APPROVED", "DISCARDED", "FAILED", "PENDING", "REVOKED"]),
  }).optional(),
  restriction_info: z.array(z.object({
    restriction_type: eventCode,
    expiration: seconds.optional(),
  })).max(30).optional(),
  disconnection_info: z.object({
    reason: z.enum(["ACCOUNT_DISCONNECTED", "BUSINESS_DOWNGRADE", "CHANGE_NUMBER", "COMPANION_INACTIVITY", "PRIMARY_INACTIVITY", "USER_RE_REGISTERED"]),
    initiated_by: z.enum(["SYSTEM", "USER"]),
  }).optional(),
});

type AccountValue = z.infer<typeof valueSchema>;
const nestedAccountEvents = new Set(["PARTNER_ADDED", "PARTNER_REMOVED", "PARTNER_APP_INSTALLED", "PARTNER_APP_UNINSTALLED", "AD_ACCOUNT_LINKED", "MM_LITE_TERMS_SIGNED"]);
const appEvents = new Set(["PARTNER_APP_INSTALLED", "PARTNER_APP_UNINSTALLED"]);
const lifecycleEvents = ["ACCOUNT_DELETED", "ACCOUNT_OFFBOARDED", "ACCOUNT_RECONNECTED", "PARTNER_REMOVED", "PARTNER_ADDED", "PARTNER_APP_INSTALLED", "PARTNER_APP_UNINSTALLED", "ACCOUNT_RESTRICTION", "ACCOUNT_VIOLATION", "DISABLED_UPDATE"];

function healthWarning(value: AccountValue): { status: string; message: string } | null {
  // A display-phone-scoped event must not change every number in the account.
  // Preserve it as a fact and let the number's explicit health recheck decide.
  if (value.phone_number) return null;
  const status = ({ ACCOUNT_DELETED: "DELETED", ACCOUNT_OFFBOARDED: "OFFBOARDED", PARTNER_REMOVED: "DISCONNECTED", PARTNER_APP_UNINSTALLED: "ACCESS_REVOKED", ACCOUNT_VIOLATION: "VIOLATION_REPORTED" } as Record<string, string>)[value.event]
    ?? (value.event === "ACCOUNT_RESTRICTION" && value.restriction_info?.length ? "RESTRICTED" : null)
    ?? (value.event === "DISABLED_UPDATE" && value.ban_info?.waba_ban_state === "DISABLE" ? "DISABLED" : null)
    ?? (value.event === "DISABLED_UPDATE" && value.ban_info?.waba_ban_state === "SCHEDULE_FOR_DISABLE" ? "DISABLE_SCHEDULED" : null);
  return status ? { status, message: `Meta reported WhatsApp account status ${status}. Check the account in WhatsApp Manager and recheck its connection.` } : null;
}

function normalizedFacts(value: AccountValue): AccountValue {
  return {
    ...value,
    ...(value.restriction_info ? { restriction_info: [...value.restriction_info].sort((a, b) => a.restriction_type.localeCompare(b.restriction_type) || (a.expiration ?? 0) - (b.expiration ?? 0)) } : {}),
  };
}

/** Called only after strict raw-body signature verification. No provider calls. */
export async function ingestWhatsAppAccountUpdate(input: {
  entryId: unknown; timestamp: unknown; value: unknown; appId: string | null; now?: Date;
}): Promise<"recorded" | "duplicate" | "ignored"> {
  const parsed = valueSchema.safeParse(input.value);
  const entryId = metaId.safeParse(input.entryId);
  const at = seconds.safeParse(input.timestamp);
  if (!parsed.success || !entryId.success || !at.success || at.data * 1000 > (input.now?.getTime() ?? Date.now()) + 300_000) return "ignored";
  const value = normalizedFacts(parsed.data);
  if (nestedAccountEvents.has(value.event) && (!value.waba_info?.waba_id || !value.waba_info.owner_business_id)) return "ignored";
  if (!nestedAccountEvents.has(value.event) && value.waba_info?.waba_id && value.waba_info.waba_id !== entryId.data) return "ignored";
  if (appEvents.has(value.event) && (!input.appId || value.waba_info?.partner_app_id !== input.appId)) return "ignored";
  if (value.waba_info?.partner_app_id && value.waba_info.partner_app_id !== input.appId) return "ignored";
  const wabaId = value.waba_info?.waba_id ?? entryId.data;
  const providerEventAt = new Date(at.data * 1000);
  const warning = healthWarning(value);

  return prisma.$transaction(async (tx) => {
    // The provider has no event ID for account_update. Serialize exact account
    // claims, then persist a deterministic event hash in the same transaction.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`whatsapp-account-update:${wabaId}`}, 0))`;
    const owners = await tx.tenant.findMany({
      where: { OR: [{ wabaId }, { wabaNumbers: { some: { wabaId } } }] },
      select: { id: true, wabaId: true, metaBusinessId: true, wabaLastSyncedAt: true }, take: 2,
    });
    if (owners.length !== 1) return "ignored";
    const tenant = owners[0];
    const ownerId = parseVerifiedMetaBusinessId(tenant.metaBusinessId)
      ?? (metaId.safeParse(tenant.metaBusinessId).success ? tenant.metaBusinessId : null);
    const declaredOwners = [value.waba_info?.owner_business_id, value.partner_client_certification_info?.client_business_id];
    if (declaredOwners.some(declared => declared && declared !== ownerId)) return "ignored";
    const scope = { tenantId: tenant.id, wabaId };
    const eventKey = createHash("sha256").update(JSON.stringify([tenant.id, wabaId, at.data, value])).digest("hex");
    if (await tx.whatsAppAccountEvent.findFirst({ where: { ...scope, eventKey }, select: { id: true } })) return "duplicate";
    const latest = await tx.whatsAppAccountEvent.findFirst({
      where: { ...scope, event: { in: lifecycleEvents }, phoneNumber: null }, orderBy: { providerEventAt: "desc" }, select: { providerEventAt: true },
    });
    // Equal-time conflicting updates cannot infer a safe provider ordering.
    const current = Boolean(warning && (!latest || latest.providerEventAt < providerEventAt));
    let applied = false;
    if (current && warning) {
      if (tenant.wabaId === wabaId && (!tenant.wabaLastSyncedAt || tenant.wabaLastSyncedAt <= providerEventAt)) {
        const changed = await tx.tenant.updateMany({
          where: { id: tenant.id, wabaId, metaBusinessId: tenant.metaBusinessId, OR: [{ wabaLastSyncedAt: null }, { wabaLastSyncedAt: { lte: providerEventAt } }] },
          data: { wabaAccountStatus: warning.status, wabaLastSyncError: warning.message },
        });
        applied = changed.count > 0;
      }
      // A failed primary CAS can mean a health recheck/ownership change raced
      // the snapshot. Never overwrite its mirror based on that stale read.
      const skipPrimary = tenant.wabaId === wabaId && !applied;
      const changed = await tx.wabaNumber.updateMany({
        where: { ...scope, tenant: { metaBusinessId: tenant.metaBusinessId }, ...(skipPrimary ? { isPrimary: false } : {}) },
        data: { accountStatus: warning.status },
      });
      applied ||= changed.count > 0;
    }
    // A Business app number tells us why it left. Match it by its digits: this
    // event can name one phone of an account that has several.
    if (value.disconnection_info || value.event === "ACCOUNT_RECONNECTED") {
      const numbers = await tx.wabaNumber.findMany({ where: { ...scope, onBusinessApp: true }, select: { id: true, displayPhoneNumber: true } });
      const ids = numbers.filter(number => !value.phone_number || number.displayPhoneNumber?.replace(/\D/g, "") === value.phone_number).map(({ id }) => id);
      if (ids.length) await tx.wabaNumber.updateMany({
        where: { id: { in: ids }, ...scope, OR: [{ appConnectedAt: null }, { appConnectedAt: { lte: providerEventAt } }] },
        data: { appDisconnectedAt: value.event === "ACCOUNT_RECONNECTED" ? null : providerEventAt },
      });
    }
    await tx.whatsAppAccountEvent.create({ data: {
      ...scope, eventKey, event: value.event, providerEventAt, phoneNumber: value.phone_number ?? null,
      facts: value as Prisma.InputJsonValue, healthStatus: warning?.status ?? null, applied,
    } });
    return "recorded";
  });
}
