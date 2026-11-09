import { prisma } from "@nexaflow/db";
import { MessageDirection, UserRole } from "@nexaflow/shared";

// Onboarding status: computed from existing tables, not persisted.
//
// We track 8 steps that move a fresh tenant from "signed up but empty"
// to "actually using the product". Each step "completes" based on a
// counted condition in an existing table — no new column, no schema
// migration. This means:
//   - Onboarding state is always consistent with reality (no stale
//     flag that says "done" when a tenant deleted everything).
//   - Re-running the wizard after deleting data shows the right state.
//   - No backfill needed for existing tenants — they auto-complete
//     past steps based on data they already have.
//
// The cost: a few `count()` queries per status check. All indexed
// (tenantId is on every model) so this stays sub-ms even for big
// tenants.

export type OnboardingStepKey =
  | "complete_profile"
  | "connect_whatsapp"
  | "import_contacts"
  | "create_template"
  | "invite_team"
  | "create_automation"
  | "create_campaign"
  | "send_message";

export interface OnboardingStep {
  key: OnboardingStepKey;
  title: string;
  description: string;
  /** What the operator clicks next; relative path the web can route to. */
  ctaHref: string;
  ctaLabel: string;
  done: boolean;
  /** Free-form context the UI may surface (e.g. "3 contacts imported"). */
  detail: string | null;
}

export interface OnboardingProfile {
  /** True once the intake wizard has been submitted. */
  complete: boolean;
  name: string;
  website: string | null;
  industry: string | null;
  referralSource: string | null;
  country: string | null;
}

export interface OnboardingStatus {
  steps: OnboardingStep[];
  completedSteps: number;
  totalSteps: number;
  completed: boolean;
  profile: OnboardingProfile;
}

export async function getOnboardingStatus(
  tenantId: string,
): Promise<OnboardingStatus> {
  // Run the count queries in parallel. Each is a small index
  // hit; total wall-clock should be <5ms even on a loaded cluster.
  const [
    tenant,
    contactCount,
    templateCount,
    teamMemberCount,
    activeAgentCount,
    activeFlowCount,
    campaignCount,
    outboundCount,
  ] =
    await Promise.all([
      prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          wabaAccessToken: true,
          wabaPhoneNumber: true,
          name: true,
          website: true,
          industry: true,
          referralSource: true,
          businessCountry: true,
          onboardingProfileAt: true,
        },
      }),
      prisma.contact.count({ where: { tenantId } }),
      prisma.whatsAppTemplate.count({ where: { tenantId } }),
      prisma.user.count({
        where: {
          tenantId,
          role: { in: [UserRole.TEAM_LEAD, UserRole.AGENT] },
        },
      }),
      prisma.aiAgent.count({
        where: { tenantId, status: "ACTIVE" },
      }),
      prisma.chatbotFlow.count({
        where: { tenantId, OR: [{ isActive: true }, { isPublished: true }] },
      }),
      prisma.campaign.count({ where: { tenantId } }),
      prisma.message.count({
        where: {
          conversation: { tenantId },
          direction: MessageDirection.OUTBOUND,
        },
      }),
    ]);

  const whatsappConnected = Boolean(
    tenant?.wabaAccessToken && tenant?.wabaPhoneNumber,
  );

  const steps: OnboardingStep[] = [
    {
      key: "complete_profile",
      title: "Complete your business profile",
      description:
        "Add the business name, country, industry, and website used across your workspace.",
      ctaHref: "/onboarding",
      ctaLabel: tenant?.onboardingProfileAt ? "Review profile" : "Complete profile",
      done: Boolean(tenant?.onboardingProfileAt),
      detail: tenant?.onboardingProfileAt ? "Business profile saved" : "Takes about one minute",
    },
    {
      key: "connect_whatsapp",
      title: "Connect WhatsApp Business",
      description:
        "Connect your number through Meta, then add your payment method in WhatsApp Manager for Meta's messaging charges.",
      ctaHref: "/whatsapp-settings",
      ctaLabel: whatsappConnected ? "Manage connection" : "Connect now",
      done: whatsappConnected,
      detail: whatsappConnected
        ? "WhatsApp account linked. Review setup in WhatsApp settings."
        : "Connect your WhatsApp Business account to get started",
    },
    {
      key: "import_contacts",
      title: "Import your first contacts",
      description:
        "Upload a CSV or add contacts manually. Required before sending campaigns.",
      ctaHref: "/contacts",
      ctaLabel: contactCount > 0 ? "View contacts" : "Add contacts",
      done: contactCount > 0,
      detail:
        contactCount > 0
          ? `${contactCount.toLocaleString()} contact${contactCount === 1 ? "" : "s"} in your CRM`
          : null,
    },
    {
      key: "create_template",
      title: "Sync or create a Meta template",
      description:
        "Prepare an approved WhatsApp template before launching an outbound campaign.",
      ctaHref: "/dashboard/templates",
      ctaLabel: templateCount > 0 ? "View templates" : "Create template",
      done: templateCount > 0,
      detail:
        templateCount > 0
          ? `${templateCount.toLocaleString()} template${templateCount === 1 ? "" : "s"} available`
          : null,
    },
    {
      key: "invite_team",
      title: "Invite your team",
      description:
        "Add an agent or team lead so conversations can be assigned and routed safely.",
      ctaHref: "/settings/teams",
      ctaLabel: teamMemberCount > 0 ? "Manage team" : "Invite teammate",
      done: teamMemberCount > 0,
      detail:
        teamMemberCount > 0
          ? `${teamMemberCount} teammate${teamMemberCount === 1 ? "" : "s"} added`
          : null,
    },
    {
      key: "create_automation",
      title: "Build your first automation",
      description:
        "Publish a chatbot flow or activate an AI agent for repeatable customer journeys.",
      ctaHref: "/flows",
      ctaLabel:
        activeAgentCount + activeFlowCount > 0 ? "View automations" : "Build automation",
      done: activeAgentCount + activeFlowCount > 0,
      detail:
        activeAgentCount + activeFlowCount > 0
          ? `${activeAgentCount + activeFlowCount} active automation${activeAgentCount + activeFlowCount === 1 ? "" : "s"}`
          : null,
    },
    {
      key: "create_campaign",
      title: "Create your first campaign",
      description:
        "Choose an audience and a Meta-approved template, then save or schedule the broadcast.",
      ctaHref: "/dashboard/campaigns",
      ctaLabel: campaignCount > 0 ? "View campaigns" : "Create campaign",
      done: campaignCount > 0,
      detail:
        campaignCount > 0
          ? `${campaignCount.toLocaleString()} campaign${campaignCount === 1 ? "" : "s"} created`
          : null,
    },
    {
      key: "send_message",
      title: "Send your first message",
      description:
        "Reply to an inbound DM from the inbox, run a test campaign, or test-drive an agent.",
      ctaHref: "/dashboard/inbox",
      ctaLabel: outboundCount > 0 ? "Open inbox" : "Open inbox to start",
      done: outboundCount > 0,
      detail:
        outboundCount > 0
          ? `${outboundCount.toLocaleString()} outbound message${outboundCount === 1 ? "" : "s"} sent`
          : null,
    },
  ];

  const completedSteps = steps.filter((s) => s.done).length;
  const profile: OnboardingProfile = {
    complete: Boolean(tenant?.onboardingProfileAt),
    name: tenant?.name ?? "",
    website: tenant?.website ?? null,
    industry: tenant?.industry ?? null,
    referralSource: tenant?.referralSource ?? null,
    country: tenant?.businessCountry ?? null,
  };
  return {
    steps,
    completedSteps,
    totalSteps: steps.length,
    completed: completedSteps === steps.length,
    profile,
  };
}

export interface SaveOnboardingProfileInput {
  businessName?: string;
  website?: string;
  country?: string;
  referralSource?: string;
  industry?: string;
}

/**
 * Persist the first-login intake wizard onto the Tenant. Sets
 * onboardingProfileAt so the gate knows the wizard is done. Returns the
 * refreshed status.
 */
export async function saveOnboardingProfile(
  tenantId: string,
  input: SaveOnboardingProfileInput,
): Promise<OnboardingStatus> {
  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      ...(input.businessName?.trim()
        ? { name: input.businessName.trim() }
        : {}),
      website: input.website?.trim() || null,
      businessCountry: input.country?.trim() || null,
      referralSource: input.referralSource?.trim() || null,
      industry: input.industry?.trim() || null,
      onboardingProfileAt: new Date(),
    },
  });
  return getOnboardingStatus(tenantId);
}
