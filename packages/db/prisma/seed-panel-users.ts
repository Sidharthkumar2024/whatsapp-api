import {
  MessageDirection,
  MessageStatus,
  PlatformRole,
  PrismaClient,
  ProductAccessSource,
  SubscriptionStatus,
  TenantStatus,
  TenantType,
  UserRole,
  UserStatus,
} from "@prisma/client";
import bcryptjs from "bcryptjs";

const prisma = new PrismaClient();

const password =
  process.env.SEED_PANEL_PASSWORD ||
  process.env.SEED_SUPER_ADMIN_PASSWORD ||
  "ChangeMe!123";

const panelUsers = [
  {
    email: process.env.SEED_SUPER_ADMIN_EMAIL ?? "admin@medscub.in",
    name: "Platform Admin",
    role: UserRole.SUPER_ADMIN,
    tenant: "platform",
    team: false,
  },
  {
    email: process.env.SEED_PARTNER_ADMIN_EMAIL ?? "partner@medscub.in",
    name: "Partner Admin",
    role: UserRole.WHITE_LABEL_ADMIN,
    tenant: "partner",
    team: false,
  },
  {
    email: process.env.SEED_BUSINESS_ADMIN_EMAIL ?? "business@medscub.in",
    name: "Business Admin",
    role: UserRole.BUSINESS_ADMIN,
    tenant: "business",
    team: false,
  },
  {
    email: process.env.SEED_TEAM_LEAD_EMAIL ?? "teamlead@medscub.in",
    name: "Team Lead",
    role: UserRole.TEAM_LEAD,
    tenant: "business",
    team: true,
  },
  {
    email: process.env.SEED_AGENT_EMAIL ?? "agent@medscub.in",
    name: "Support Agent",
    role: UserRole.AGENT,
    tenant: "business",
    team: true,
  },
] as const;

async function upsertTenant(args: {
  name: string;
  domain: string;
  type: TenantType;
  parentTenantId?: string | null;
  messageQuotaPerMonth?: number;
}) {
  return prisma.tenant.upsert({
    where: { domain: args.domain },
    update: {
      name: args.name,
      type: args.type,
      status: TenantStatus.ACTIVE,
      parentTenantId: args.parentTenantId ?? null,
      messageQuotaPerMonth: args.messageQuotaPerMonth ?? 1_000_000,
      contactLimit: 25_000,
      agentLimit: 25,
      aiCreditsPerMonth: 5_000,
      campaignLimit: 1_000,
    },
    create: {
      name: args.name,
      domain: args.domain,
      type: args.type,
      status: TenantStatus.ACTIVE,
      parentTenantId: args.parentTenantId ?? null,
      messageQuotaPerMonth: args.messageQuotaPerMonth ?? 1_000_000,
      contactLimit: 25_000,
      agentLimit: 25,
      aiCreditsPerMonth: 5_000,
      campaignLimit: 1_000,
    },
  });
}

async function ensureTeam(tenantId: string) {
  const name = "Front Desk Team";
  const existing = await prisma.team.findFirst({ where: { tenantId, name } });
  if (existing) return existing;
  return prisma.team.create({
    data: {
      tenantId,
      name,
      description: "Seeded demo team for live panel access.",
    },
  });
}

async function ensureWallet(
  tenantId: string,
  balanceCredits: number,
  creditLimit: number,
) {
  const wallet = await prisma.wallet.upsert({
    where: { tenantId_type: { tenantId, type: "WHATSAPP_USAGE" } },
    update: {
      balanceCredits,
      creditLimit,
      lowBalanceThreshold: 500,
      status: "ACTIVE",
    },
    create: {
      tenantId,
      type: "WHATSAPP_USAGE",
      balanceCredits,
      creditLimit,
      lowBalanceThreshold: 500,
      status: "ACTIVE",
    },
  });
  // Ledger rule: every balance is backed by transactions. Without this
  // row the reconciliation worker (T-023) flags the seeded wallet as
  // drifted on every scan. Keyed on (walletId, referenceType,
  // referenceId) so re-running the seed updates the same entry.
  await prisma.walletTransaction.upsert({
    where: {
      walletId_referenceType_referenceId: {
        walletId: wallet.id,
        referenceType: "Seed",
        referenceId: "panel-seed",
      },
    },
    update: {
      amountCredits: balanceCredits,
      balanceAfterCredits: balanceCredits,
    },
    create: {
      walletId: wallet.id,
      tenantId,
      type: "MANUAL_ADJUSTMENT",
      direction: "CREDIT",
      amountCredits: balanceCredits,
      balanceAfterCredits: balanceCredits,
      reason: "Seeded demo balance",
      referenceType: "Seed",
      referenceId: "panel-seed",
    },
  });
  return wallet;
}

async function ensureSubscription(
  tenantId: string,
  planName: "PRO" | "ENTERPRISE",
) {
  const plan = await prisma.plan.findFirst({ where: { name: planName } });
  if (!plan) return null;

  const currentPeriodStart = new Date();
  const currentPeriodEnd = new Date(currentPeriodStart);
  currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + 1);

  const existing = await prisma.subscription.findFirst({
    where: { tenantId, status: SubscriptionStatus.ACTIVE },
    orderBy: { createdAt: "desc" },
  });

  if (existing) {
    return prisma.subscription.update({
      where: { id: existing.id },
      data: { planId: plan.id, currentPeriodStart, currentPeriodEnd },
    });
  }

  return prisma.subscription.create({
    data: {
      tenantId,
      planId: plan.id,
      status: SubscriptionStatus.ACTIVE,
      currentPeriodStart,
      currentPeriodEnd,
    },
  });
}

async function ensurePartnerProductAccess(partnerTenantId: string) {
  const products = await prisma.product.findMany({
    where: { isGlobalEnabled: true },
    select: { id: true },
  });

  for (const product of products) {
    await prisma.partnerProductAccess.upsert({
      where: {
        partnerTenantId_productId: {
          partnerTenantId,
          productId: product.id,
        },
      },
      update: { enabled: true },
      create: {
        partnerTenantId,
        productId: product.id,
        enabled: true,
        source: ProductAccessSource.SUPER_ADMIN,
        limits: {
          seeded: true,
          note: "Local panel audit entitlement",
        },
      },
    });
  }

  console.log(`✓ Enabled ${products.length} products for the demo partner`);
}

async function upsertUser(args: {
  email: string;
  name: string;
  role: UserRole;
  tenantId: string | null;
  assignedTeamId?: string | null;
  platformRole?: PlatformRole | null;
}) {
  const normalizedEmail = args.email.toLowerCase();
  const passwordHash = await bcryptjs.hash(password, 12);
  const existing = await prisma.user.findFirst({
    where: { email: normalizedEmail },
  });

  const data = {
    name: args.name,
    password: passwordHash,
    role: args.role,
    tenantId: args.tenantId,
    assignedTeamId: args.assignedTeamId ?? null,
    platformRole:
      args.role === UserRole.SUPER_ADMIN
        ? (args.platformRole ?? PlatformRole.OWNER)
        : null,
    status: UserStatus.ACTIVE,
    emailVerified: new Date(),
  };

  if (existing) {
    return prisma.user.update({
      where: { id: existing.id },
      data,
    });
  }

  return prisma.user.create({
    data: {
      email: normalizedEmail,
      ...data,
    },
  });
}

async function ensureInboxDemo(args: {
  tenantId: string;
  teamId: string;
  agentId: string;
}) {
  const now = Date.now();
  const chats = [
    {
      key: "priya",
      name: "Priya Sharma",
      phoneNumber: "+919810000101",
      labels: ["VIP", "Pinned"],
      messages: [
        {
          direction: MessageDirection.OUTBOUND,
          status: MessageStatus.READ,
          content:
            "Hi Priya! Your salon appointment is confirmed for today at 4:00 PM.",
          minutesAgo: 82,
        },
        {
          direction: MessageDirection.INBOUND,
          status: MessageStatus.DELIVERED,
          content: "Can I move my appointment to 5 PM? 😊",
          minutesAgo: 12,
        },
      ],
    },
    {
      key: "rahul",
      name: "Rahul Verma",
      phoneNumber: "+919810000102",
      labels: [],
      messages: [
        {
          direction: MessageDirection.INBOUND,
          status: MessageStatus.DELIVERED,
          content: "I have completed the payment.",
          minutesAgo: 48,
        },
        {
          direction: MessageDirection.OUTBOUND,
          status: MessageStatus.READ,
          content:
            "Thank you! Payment received. We have sent your confirmation.",
          minutesAgo: 43,
        },
      ],
    },
    {
      key: "meera",
      name: "Meera Kapoor",
      phoneNumber: "+919810000103",
      labels: ["New lead"],
      messages: [
        {
          direction: MessageDirection.INBOUND,
          status: MessageStatus.DELIVERED,
          content: "📷 Photo",
          minutesAgo: 190,
        },
        {
          direction: MessageDirection.INBOUND,
          status: MessageStatus.DELIVERED,
          content: "I would like this hairstyle. Is it available this weekend?",
          minutesAgo: 188,
        },
      ],
    },
    {
      key: "arjun",
      name: "Arjun Singh",
      phoneNumber: "+919810000104",
      labels: ["Pricing"],
      messages: [
        {
          direction: MessageDirection.INBOUND,
          status: MessageStatus.DELIVERED,
          content:
            "Hello, please share the price list for your grooming packages.",
          minutesAgo: 1_460,
        },
      ],
    },
    {
      key: "sana",
      name: "Sana Khan",
      phoneNumber: "+919810000105",
      labels: [],
      messages: [
        {
          direction: MessageDirection.OUTBOUND,
          status: MessageStatus.READ,
          content: "Your slot is booked for tomorrow at 11:30 AM.",
          minutesAgo: 2_940,
        },
        {
          direction: MessageDirection.INBOUND,
          status: MessageStatus.DELIVERED,
          content: "Great, see you tomorrow 😊",
          minutesAgo: 2_935,
        },
      ],
    },
  ] as const;

  for (const chat of chats) {
    const contact = await prisma.contact.upsert({
      where: {
        tenantId_phoneNumber: {
          tenantId: args.tenantId,
          phoneNumber: chat.phoneNumber,
        },
      },
      update: {
        name: chat.name,
        tags: [...chat.labels],
        lastInteractionAt: new Date(
          now - chat.messages.at(-1)!.minutesAgo * 60_000,
        ),
      },
      create: {
        tenantId: args.tenantId,
        phoneNumber: chat.phoneNumber,
        name: chat.name,
        tags: [...chat.labels],
        lastInteractionAt: new Date(
          now - chat.messages.at(-1)!.minutesAgo * 60_000,
        ),
      },
    });

    const existing = await prisma.conversation.findFirst({
      where: { tenantId: args.tenantId, contactId: contact.id },
    });
    const latest = new Date(now - chat.messages.at(-1)!.minutesAgo * 60_000);
    const conversation = existing
      ? await prisma.conversation.update({
          where: { id: existing.id },
          data: {
            agentId: args.agentId,
            teamId: args.teamId,
            labels: [...chat.labels],
            isActive: true,
            lastMessageAt: latest,
          },
        })
      : await prisma.conversation.create({
          data: {
            tenantId: args.tenantId,
            contactId: contact.id,
            agentId: args.agentId,
            teamId: args.teamId,
            labels: [...chat.labels],
            isActive: true,
            lastMessageAt: latest,
          },
        });

    for (const [index, message] of chat.messages.entries()) {
      const createdAt = new Date(now - message.minutesAgo * 60_000);
      await prisma.message.upsert({
        where: { metaMessageId: `nexaflow-local-${chat.key}-${index + 1}` },
        update: {
          conversationId: conversation.id,
          direction: message.direction,
          status: message.status,
          content: message.content,
          createdAt,
          deliveredAt:
            message.status === MessageStatus.DELIVERED ? createdAt : null,
          readAt: message.status === MessageStatus.READ ? createdAt : null,
        },
        create: {
          conversationId: conversation.id,
          direction: message.direction,
          status: message.status,
          content: message.content,
          metaMessageId: `nexaflow-local-${chat.key}-${index + 1}`,
          createdAt,
          deliveredAt:
            message.status === MessageStatus.DELIVERED ? createdAt : undefined,
          readAt: message.status === MessageStatus.READ ? createdAt : undefined,
        },
      });
    }
  }

  console.log(`✓ Seeded ${chats.length} inbox conversations`);
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo panel users cannot be seeded in production. Use the production owner bootstrap.");
  }
  const databaseUrl = process.env.DATABASE_URL;
  const host = databaseUrl && URL.canParse(databaseUrl) ? new URL(databaseUrl).hostname : null;
  if (!process.env.SEED_PANEL_PASSWORD && !process.env.SEED_SUPER_ADMIN_PASSWORD &&
      !["localhost", "127.0.0.1", "[::1]"].includes(host ?? "")) {
    throw new Error("SEED_PANEL_PASSWORD is required when seeding a non-loopback development database.");
  }
  const platform = await upsertTenant({
    name: "NexaFlow Platform",
    domain: "platform.nexaflow.local",
    type: TenantType.DIRECT,
    messageQuotaPerMonth: 1_000_000,
  });

  const partner = await upsertTenant({
    name: process.env.SEED_PARTNER_TENANT_NAME ?? "Medscub Partner Demo",
    domain:
      process.env.SEED_PARTNER_TENANT_DOMAIN ?? "partner.demo.medscub.local",
    type: TenantType.WHITE_LABEL,
    messageQuotaPerMonth: 1_000_000,
  });

  const business = await upsertTenant({
    name: process.env.SEED_BUSINESS_TENANT_NAME ?? "Cutz & Bangs Demo Business",
    domain:
      process.env.SEED_BUSINESS_TENANT_DOMAIN ??
      "cutz-bangs.demo.medscub.local",
    type: TenantType.BUSINESS,
    parentTenantId: partner.id,
    messageQuotaPerMonth: 1_000_000,
  });

  const team = await ensureTeam(business.id);

  await ensureWallet(partner.id, 50_000, 100_000);
  await ensureWallet(business.id, 25_000, 50_000);
  await ensureSubscription(partner.id, "ENTERPRISE");
  await ensureSubscription(business.id, "PRO");
  await ensurePartnerProductAccess(partner.id);

  await prisma.branding.upsert({
    where: { tenantId: partner.id },
    update: {
      primaryColor: "#0f172a",
      secondaryColor: "#e2e8f0",
      accentColor: "#10b981",
      fontFamily: "Inter",
    },
    create: {
      tenantId: partner.id,
      primaryColor: "#0f172a",
      secondaryColor: "#e2e8f0",
      accentColor: "#10b981",
      fontFamily: "Inter",
    },
  });

  const tenants = { platform, partner, business };
  const users = [];

  for (const panelUser of panelUsers) {
    const tenant = tenants[panelUser.tenant];
    users.push(
      await upsertUser({
        email: panelUser.email,
        name: panelUser.name,
        role: panelUser.role,
        tenantId: tenant.id,
        assignedTeamId: panelUser.team ? team.id : null,
      }),
    );
  }

  const agent = users.find((user) => user.role === UserRole.AGENT);
  if (!agent) throw new Error("Agent seed user was not created.");
  await ensureInboxDemo({
    tenantId: business.id,
    teamId: team.id,
    agentId: agent.id,
  });

  console.log("✓ Seeded panel users");
  for (const user of users) {
    console.log(`  ${user.role}: ${user.email}`);
  }
  console.log(
    "  Password: value of SEED_PANEL_PASSWORD (or SEED_SUPER_ADMIN_PASSWORD)",
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
