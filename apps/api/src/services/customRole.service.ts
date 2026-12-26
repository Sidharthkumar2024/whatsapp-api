/**
 * Custom roles (ADR-073). A role is built on TEAM_LEAD or AGENT and keeps a
 * subset of that base role's permissions, plus privacy rules: which chats
 * the member sees, whether phone numbers are hidden, whether exports work.
 *
 * Roles can only remove abilities. Every query is scoped by tenantId, and
 * every change clears the cached auth context of the role's members so it
 * takes effect on their next request.
 */
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, UserRole, type Permission } from "@nexaflow/shared";
import { invalidateAuthContext } from "../lib/redis";

export const CUSTOM_ROLE_BASES = [UserRole.TEAM_LEAD, UserRole.AGENT] as const;
export type CustomRoleBase = (typeof CUSTOM_ROLE_BASES)[number];
export const MAX_CUSTOM_ROLES = 30;

/** Plain-language names for the abilities a role can keep or remove. */
export const PERMISSION_LABELS: Partial<Record<Permission, { group: string; label: string }>> = {
  [Permissions.CONVERSATION_READ]: { group: "Inbox", label: "Read chats" },
  [Permissions.CONVERSATION_REPLY]: { group: "Inbox", label: "Reply to chats" },
  [Permissions.WHATSAPP_CALL_ANSWER]: { group: "Inbox", label: "Answer WhatsApp calls" },
  [Permissions.CONTACT_READ]: { group: "Contacts", label: "View contacts" },
  [Permissions.CONTACT_CREATE]: { group: "Contacts", label: "Add and edit contacts" },
  [Permissions.CONTACT_IMPORT]: { group: "Contacts", label: "Import contacts" },
  [Permissions.LEAD_UPDATE]: { group: "Sales", label: "Update leads and deals" },
  [Permissions.CAMPAIGN_CREATE]: { group: "Campaigns", label: "Create campaigns" },
  [Permissions.CAMPAIGN_SEND]: { group: "Campaigns", label: "Send campaigns" },
  [Permissions.WORKFORCE_MANAGE]: { group: "Team", label: "Manage team, tasks and shifts" },
  [Permissions.COMPLIANCE_REVIEW]: { group: "Team", label: "Review compliance" },
  [Permissions.KNOWLEDGE_BASE_MANAGE]: { group: "AI", label: "Edit knowledge base" },
  [Permissions.AI_AGENT_MANAGE]: { group: "AI", label: "Edit AI agents" },
  [Permissions.META_ADS_VIEW]: { group: "Ads", label: "View Meta ads" },
  [Permissions.GOOGLE_ADS_VIEW]: { group: "Ads", label: "View Google ads" },
};

export function basePermissions(base: CustomRoleBase): Permission[] {
  return RolePermissions[base];
}

/** Pure: refuse anything the base role doesn't have; de-duplicate. */
export function cleanPermissions(base: CustomRoleBase, requested: string[]): Permission[] {
  const allowed = new Set<string>(basePermissions(base));
  const extra = requested.filter((p) => !allowed.has(p));
  if (extra.length) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `A role built on ${base === UserRole.AGENT ? "Agent" : "Team lead"} can't have: ${extra.join(", ")}.`);
  }
  return [...new Set(requested)] as Permission[];
}

export interface CustomRoleInput {
  name: string;
  baseRole: CustomRoleBase;
  permissions: string[];
  chatScope: "all" | "team" | "assigned";
  maskPhone: boolean;
  allowExport: boolean;
  /** ADR-087: WhatsApp numbers whose chats members see; empty = all. */
  numberIds?: string[];
  signReplies?: boolean;
  /** Sign in again after this many hours (1–720); null = normal sessions. */
  sessionHours?: number | null;
  /** ADR-173: deals members see; null = usual for the base role. */
  crmScope?: "all" | "team" | "own" | "none" | null;
}

const select = {
  id: true, name: true, baseRole: true, permissions: true, chatScope: true, maskPhone: true, allowExport: true,
  numberIds: true, signReplies: true, sessionHours: true, crmScope: true,
  createdAt: true, updatedAt: true, _count: { select: { users: true } },
} as const;

type Row = { id: string; name: string; baseRole: string; permissions: string[]; chatScope: string; maskPhone: boolean; allowExport: boolean; numberIds: string[]; signReplies: boolean; sessionHours: number | null; createdAt: Date; updatedAt: Date; _count: { users: number } };
const view = ({ _count, ...r }: Row) => ({ ...r, memberCount: _count.users, allowExport: r.allowExport && !r.maskPhone });

/** Agents only ever see their own chats, so their roles can't be set wider. */
function normalise(input: CustomRoleInput) {
  return {
    name: input.name.trim(),
    permissions: cleanPermissions(input.baseRole, input.permissions),
    chatScope: input.baseRole === UserRole.AGENT ? "assigned" : input.chatScope,
    maskPhone: input.maskPhone,
    allowExport: input.allowExport && !input.maskPhone,
    numberIds: [...new Set(input.numberIds ?? [])],
    signReplies: input.signReplies ?? false,
    sessionHours: input.sessionHours ?? null,
    crmScope: input.baseRole === UserRole.AGENT && input.crmScope !== "none" ? null : input.crmScope ?? null,
  };
}

/** Pure (ADR-087): the member's name in bold above a text reply. */
export function signReply(body: string, name: string | null | undefined): string {
  const clean = (name ?? "").replace(/[*_~`\r\n]+/g, " ").trim().slice(0, 60);
  if (!clean || !body.trim()) return body;
  return `*${clean}*\n${body}`.slice(0, 4096);
}

/**
 * Pure (ADR-087): has a sign-in outlived the role's session length?
 * `sessionStartedAt` is when the member last signed in with a password,
 * passkey or Google — refreshing the token doesn't restart it.
 */
export function sessionOverLimit(sessionStartedAt: number, sessionHours: number | null | undefined, now = Date.now()): boolean {
  return !!sessionHours && now - sessionStartedAt > sessionHours * 60 * 60 * 1000;
}

/** Number access may only name this business's own WhatsApp numbers. */
async function assertOwnNumbers(tenantId: string, numberIds: string[]) {
  if (!numberIds.length) return;
  const found = await prisma.wabaNumber.count({ where: { tenantId, id: { in: numberIds } } });
  if (found !== numberIds.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose WhatsApp numbers from this account.");
}

async function invalidateMembers(tenantId: string, roleId: string) {
  const users = await prisma.user.findMany({ where: { tenantId, customRoleId: roleId }, select: { id: true } });
  await Promise.all(users.map((u) => invalidateAuthContext(u.id)));
}

export async function listCustomRoles(tenantId: string) {
  const rows = await prisma.customRole.findMany({ where: { tenantId }, orderBy: { name: "asc" }, select });
  const numbers = await prisma.wabaNumber.findMany({
    where: { tenantId }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { id: true, label: true, displayPhoneNumber: true, isPrimary: true, status: true },
  });
  return {
    roles: rows.map(view),
    numbers,
    bases: CUSTOM_ROLE_BASES.map((base) => ({
      role: base,
      permissions: basePermissions(base).map((key) => ({ key, ...(PERMISSION_LABELS[key] ?? { group: "Other", label: key }) })),
    })),
  };
}

export async function createCustomRole(tenantId: string, input: CustomRoleInput) {
  const count = await prisma.customRole.count({ where: { tenantId } });
  if (count >= MAX_CUSTOM_ROLES) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `You can have up to ${MAX_CUSTOM_ROLES} roles.`);
  const data = normalise(input);
  await assertOwnNumbers(tenantId, data.numberIds);
  await assertNameFree(tenantId, data.name);
  return view(await prisma.customRole.create({ data: { tenantId, baseRole: input.baseRole, ...data }, select }) as Row);
}

export async function updateCustomRole(tenantId: string, id: string, input: Omit<CustomRoleInput, "baseRole">) {
  const existing = await prisma.customRole.findFirst({ where: { id, tenantId }, select: { id: true, name: true, baseRole: true } });
  if (!existing) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Role not found.");
  const data = normalise({ ...input, baseRole: existing.baseRole as CustomRoleBase });
  await assertOwnNumbers(tenantId, data.numberIds);
  if (data.name.toLowerCase() !== existing.name.toLowerCase()) await assertNameFree(tenantId, data.name);
  await prisma.customRole.updateMany({ where: { id, tenantId }, data });
  await invalidateMembers(tenantId, id);
  const row = await prisma.customRole.findFirst({ where: { id, tenantId }, select });
  return { before: existing, after: view(row as Row) };
}

/** Refused while members use the role: removing it would widen their access. */
export async function deleteCustomRole(tenantId: string, id: string) {
  const existing = await prisma.customRole.findFirst({ where: { id, tenantId }, select: { id: true, name: true, _count: { select: { users: true } } } });
  if (!existing) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Role not found.");
  if (existing._count.users > 0) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `${existing._count.users} member(s) still have this role. Give them another role first.`);
  }
  await prisma.customRole.deleteMany({ where: { id, tenantId } });
  return { id, name: existing.name };
}

async function assertNameFree(tenantId: string, name: string) {
  const clash = await prisma.customRole.findFirst({ where: { tenantId, name: { equals: name, mode: "insensitive" } }, select: { id: true } });
  if (clash) throw new ApiError(ErrorCodes.CONFLICT, 409, "A role with this name already exists.");
}
