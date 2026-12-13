import type { Prisma } from "@nexaflow/db";

// Management responses are allowlisted independently of the database model.
// Keep selects and serializers explicit so a future column cannot become an API field.
export const tenantSummarySelect = {
  id: true, name: true, type: true, status: true, domain: true,
  parentTenantId: true, partnerModel: true, partnerMarginEnabled: true,
  createdAt: true, updatedAt: true,
} as const satisfies Prisma.TenantSelect;

export const tenantManagementSelect = {
  ...tenantSummarySelect,
  logoUrl: true, brandColors: true, customCss: true,
  messageQuotaPerMonth: true, contactLimit: true, agentLimit: true, aiCreditsPerMonth: true,
} as const satisfies Prisma.TenantSelect;

export const tenantListSelect = {
  ...tenantSummarySelect,
  _count: { select: { users: true, contacts: true, campaigns: true } },
} as const satisfies Prisma.TenantSelect;

export const tenantDetailSelect = {
  ...tenantManagementSelect,
  _count: { select: { users: true, contacts: true, campaigns: true, conversations: true } },
  subscriptions: { select: {
    id: true, tenantId: true, planId: true, status: true, isTrial: true, trialEndsAt: true,
    currentPeriodStart: true, currentPeriodEnd: true, cancelledAt: true, createdAt: true, updatedAt: true,
    plan: { select: { id: true, name: true, displayName: true, description: true, priceInPaisa: true, billingCycle: true } },
  } },
} as const satisfies Prisma.TenantSelect;

export const createdTenantAdminSelect = {
  id: true, name: true, email: true, role: true, status: true, tenantId: true,
  emailVerified: true, createdAt: true, updatedAt: true,
} as const satisfies Prisma.UserSelect;

type SummaryRow = Prisma.TenantGetPayload<{ select: typeof tenantSummarySelect }>;
type ManagementRow = Prisma.TenantGetPayload<{ select: typeof tenantManagementSelect }>;
type ListRow = Prisma.TenantGetPayload<{ select: typeof tenantListSelect }>;
type DetailRow = Prisma.TenantGetPayload<{ select: typeof tenantDetailSelect }>;
type AdminRow = Prisma.UserGetPayload<{ select: typeof createdTenantAdminSelect }>;

function tenantSummary(row: SummaryRow) {
  return {
    id: row.id, name: row.name, type: row.type, status: row.status, domain: row.domain,
    parentTenantId: row.parentTenantId, partnerModel: row.partnerModel, partnerMarginEnabled: row.partnerMarginEnabled,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

export function publicTenantManagement(row: ManagementRow) {
  return {
    ...tenantSummary(row),
    logoUrl: row.logoUrl, brandColors: row.brandColors, customCss: row.customCss,
    messageQuotaPerMonth: row.messageQuotaPerMonth, contactLimit: row.contactLimit,
    agentLimit: row.agentLimit, aiCreditsPerMonth: row.aiCreditsPerMonth,
  };
}

export function publicTenantListItem(row: ListRow) {
  return {
    ...tenantSummary(row),
    _count: { users: row._count.users, contacts: row._count.contacts, campaigns: row._count.campaigns },
  };
}

export function publicTenantDetail(row: DetailRow) {
  return {
    ...publicTenantManagement(row),
    _count: { users: row._count.users, contacts: row._count.contacts, campaigns: row._count.campaigns, conversations: row._count.conversations },
    subscriptions: row.subscriptions.map(subscription => ({
      id: subscription.id, tenantId: subscription.tenantId, planId: subscription.planId, status: subscription.status,
      isTrial: subscription.isTrial, trialEndsAt: subscription.trialEndsAt,
      currentPeriodStart: subscription.currentPeriodStart, currentPeriodEnd: subscription.currentPeriodEnd,
      cancelledAt: subscription.cancelledAt, createdAt: subscription.createdAt, updatedAt: subscription.updatedAt,
      plan: {
        id: subscription.plan.id, name: subscription.plan.name, displayName: subscription.plan.displayName,
        description: subscription.plan.description, priceInPaisa: subscription.plan.priceInPaisa, billingCycle: subscription.plan.billingCycle,
      },
    })),
  };
}

export function publicCreatedTenantAdmin(row: AdminRow) {
  return {
    id: row.id, name: row.name, email: row.email, role: row.role, status: row.status,
    tenantId: row.tenantId, emailVerified: row.emailVerified, createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}
