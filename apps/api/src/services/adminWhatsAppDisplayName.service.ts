import { prisma, Prisma, TenantStatus, TenantType } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { syncWhatsAppBusinessStatus } from "./whatsappConfig.service";

const DISPLAY_NAME_SELECT = {
  id: true,
  name: true,
  type: true,
  status: true,
  wabaId: true,
  wabaPhoneNumber: true,
  wabaDisplayPhoneNumber: true,
  wabaBusinessName: true,
  wabaAccountStatus: true,
  wabaLastSyncedAt: true,
  wabaLastSyncError: true,
} satisfies Prisma.TenantSelect;

type DisplayNameTenant = Prisma.TenantGetPayload<{
  select: typeof DISPLAY_NAME_SELECT;
}>;

export type DisplayNameCaseState =
  | "NOT_CONNECTED"
  | "APPROVED"
  | "PENDING"
  | "ACTION_REQUIRED"
  | "ERROR"
  | "UNKNOWN";

export interface AdminWhatsAppDisplayNameCase {
  tenantId: string;
  tenantName: string;
  tenantType: "DIRECT" | "BUSINESS";
  tenantStatus: "ACTIVE" | "SUSPENDED";
  connected: boolean;
  wabaId: string | null;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  displayNameStatus: string | null;
  state: DisplayNameCaseState;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

export interface AdminWhatsAppDisplayNameList {
  items: AdminWhatsAppDisplayNameCase[];
  summary: {
    total: number;
    approved: number;
    pending: number;
    actionRequired: number;
    notConnected: number;
    unknown: number;
  };
}

function deriveState(row: DisplayNameTenant): DisplayNameCaseState {
  if (!row.wabaId || !row.wabaPhoneNumber) return "NOT_CONNECTED";
  if (row.wabaLastSyncError) return "ERROR";

  const status = row.wabaAccountStatus?.trim().toUpperCase();
  if (status === "APPROVED" || status === "AVAILABLE_WITHOUT_REVIEW") {
    return "APPROVED";
  }
  if (status === "PENDING_REVIEW") return "PENDING";
  if (status === "DECLINED" || status === "EXPIRED") {
    return "ACTION_REQUIRED";
  }
  return "UNKNOWN";
}

function toDisplayNameCase(
  row: DisplayNameTenant,
): AdminWhatsAppDisplayNameCase {
  return {
    tenantId: row.id,
    tenantName: row.name,
    tenantType: row.type as "DIRECT" | "BUSINESS",
    tenantStatus: row.status as "ACTIVE" | "SUSPENDED",
    connected: Boolean(row.wabaId && row.wabaPhoneNumber),
    wabaId: row.wabaId,
    phoneNumberId: row.wabaPhoneNumber,
    displayPhoneNumber: row.wabaDisplayPhoneNumber,
    verifiedName: row.wabaBusinessName,
    displayNameStatus: row.wabaAccountStatus,
    state: deriveState(row),
    lastSyncedAt: row.wabaLastSyncedAt?.toISOString() ?? null,
    lastSyncError: row.wabaLastSyncError,
  };
}

function summarize(
  items: AdminWhatsAppDisplayNameCase[],
): AdminWhatsAppDisplayNameList["summary"] {
  return {
    total: items.length,
    approved: items.filter((item) => item.state === "APPROVED").length,
    pending: items.filter((item) => item.state === "PENDING").length,
    actionRequired: items.filter(
      (item) => item.state === "ACTION_REQUIRED" || item.state === "ERROR",
    ).length,
    notConnected: items.filter((item) => item.state === "NOT_CONNECTED").length,
    unknown: items.filter((item) => item.state === "UNKNOWN").length,
  };
}

/**
 * Platform-wide, redacted display-name review view. The caller must be a
 * SUPER_ADMIN; the route applies that gate before this service is reached.
 * Access tokens are intentionally absent from both the select and response.
 */
export async function listAdminWhatsAppDisplayNameCases(): Promise<AdminWhatsAppDisplayNameList> {
  const rows = await prisma.tenant.findMany({
    where: {
      type: { in: [TenantType.DIRECT, TenantType.BUSINESS] },
      status: { not: TenantStatus.DELETED },
    },
    select: DISPLAY_NAME_SELECT,
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  const items = rows.map(toDisplayNameCase);
  return { items, summary: summarize(items) };
}

/**
 * Reuses the tenant-scoped Meta status synchronizer instead of duplicating
 * credential handling or Graph API behavior. Only customer workspaces may be
 * targeted, and the returned shape remains redacted.
 */
export async function syncAdminWhatsAppDisplayNameCase(
  tenantId: string,
): Promise<AdminWhatsAppDisplayNameCase> {
  const target = await prisma.tenant.findFirst({
    where: {
      id: tenantId,
      type: { in: [TenantType.DIRECT, TenantType.BUSINESS] },
      status: { not: TenantStatus.DELETED },
    },
    select: { id: true },
  });
  if (!target) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer workspace not found.");
  }

  await syncWhatsAppBusinessStatus(target.id);
  const row = await prisma.tenant.findUnique({
    where: { id: target.id },
    select: DISPLAY_NAME_SELECT,
  });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer workspace not found.");
  }
  return toDisplayNameCase(row);
}
