import { prisma, type Prisma } from "@nexaflow/db";
import { getDomainHealthQueue, makeBullJobId, type WhiteLabelSetupEmailJob } from "../lib/queue";
import { workspaceWebOrigin } from "../lib/webOrigins";
import { getDomainRecordInstructions, paidWhiteLabelSetupAvailable } from "./domain.service";
import { sendEmail } from "./email.service";

export type SetupEmailStatus = "QUEUED" | "SENT" | "FAILED" | null;
type SetupEmailRecipient = Omit<WhiteLabelSetupEmailJob, "kind">;

function jobId({ tenantId, domainId, ownerId }: SetupEmailRecipient) {
  return makeBullJobId("white-label-setup-email", tenantId, domainId, ownerId);
}

function paidCustomerDomain(tenantId: string): Prisma.DomainWhereInput {
  return {
    tenantId, portalType: "CUSTOMER", status: { not: "SUSPENDED" },
    tenant: {
      type: "WHITE_LABEL", status: "ACTIVE", domainAsleepSince: null,
      partnerTier: { is: { whiteLabel: true, isActive: true, feePaise: { gt: 0 } } },
      partnerTierPaidUntil: { gt: new Date() },
    },
  };
}

function verifiedPartnerOwner(tenantId: string): Prisma.UserWhereInput {
  return {
    tenantId, status: "ACTIVE", role: "WHITE_LABEL_ADMIN", emailVerified: { not: null },
    OR: [{ partnerRole: "OWNER" }, { partnerRole: null }],
  };
}

async function eligibleRecipient({ tenantId, domainId, ownerId }: SetupEmailRecipient) {
  if (!paidWhiteLabelSetupAvailable()) return null;
  const [domain, owner] = await Promise.all([
    prisma.domain.findFirst({
      where: { ...paidCustomerDomain(tenantId), id: domainId },
      select: { domain: true, cnameHost: true, cnameValue: true, txtHost: true, txtValue: true },
    }),
    prisma.user.findFirst({
      where: { ...verifiedPartnerOwner(tenantId), id: ownerId },
      select: { email: true },
    }),
  ]);
  return domain && owner ? { domain, email: owner.email } : null;
}

async function withQueueDeadline<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), 1600); }),
    ]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export async function whiteLabelSetupEmailStatus(input: SetupEmailRecipient): Promise<SetupEmailStatus> {
  return withQueueDeadline(async () => {
    const job = await getDomainHealthQueue().getJob(jobId(input));
    if (!job) return await eligibleRecipient(input) ? "FAILED" : null;
    const state = await job.getState();
    if (state === "completed") return "SENT";
    return state === "failed" ? "FAILED" : "QUEUED";
  }, "FAILED");
}

export async function requestWhiteLabelSetupEmail(input: SetupEmailRecipient, retry = false): Promise<SetupEmailStatus> {
  if (!await eligibleRecipient(input)) return null;
  return withQueueDeadline(async () => {
    const queue = getDomainHealthQueue();
    const id = jobId(input);
    const existing = await queue.getJob(id);
    if (existing) {
      const state = await existing.getState();
      if (state === "completed") return "SENT";
      if (state !== "failed") return "QUEUED";
      if (!retry) return "FAILED";
      try {
        await existing.retry("failed", { resetAttemptsMade: true, resetAttemptsStarted: true });
      } catch {
        if ((await existing.getState()) === "failed") return "FAILED";
      }
      return "QUEUED";
    }
    await queue.add("partner-setup-email", { kind: "setup-email", ...input }, {
      jobId: id, attempts: 5, backoff: { type: "exponential", delay: 30_000 },
      removeOnComplete: { age: 30 * 86_400, count: 5000 },
    });
    return "QUEUED";
  }, "FAILED");
}

/** A domain can be saved during the initial grace period and paid from Partner plan later. */
export async function requestSavedWhiteLabelSetupEmails(tenantId: string): Promise<void> {
  if (!paidWhiteLabelSetupAvailable()) return;
  const domains = await prisma.domain.findMany({ where: paidCustomerDomain(tenantId), select: { id: true } });
  if (!domains.length) return;
  const owner = await prisma.user.findFirst({
    where: verifiedPartnerOwner(tenantId), orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true },
  });
  if (!owner) return;
  await Promise.all(domains.map(({ id: domainId }) => requestWhiteLabelSetupEmail({ tenantId, domainId, ownerId: owner.id })));
}

export async function deliverWhiteLabelSetupEmail(input: SetupEmailRecipient): Promise<void> {
  const recipient = await eligibleRecipient(input);
  if (!recipient) throw new Error("The verified owner or paid white-label term is unavailable.");
  const records = getDomainRecordInstructions(recipient.domain);
  try {
    await sendEmail({
      to: recipient.email,
      subject: "DNS instructions for your white-label portal",
      text: [
        `Your setup for ${recipient.domain.domain} is saved.`,
        "Add these records at your DNS provider:",
        ...records.map(({ type, host, value }) => `${type} ${host} → ${value}`),
        `Check DNS, HTTPS and login readiness in ${workspaceWebOrigin()}/partner/whitelabel.`,
      ].join("\n\n"),
      requireDelivery: true,
      idempotencyKey: jobId(input),
    });
  } catch {
    throw new Error("Could not deliver the white-label setup email.");
  }
}
