import { Worker } from "bullmq";
import {
  prisma,
  DripSequenceStatus,
  DripSequenceTrigger,
  DripEnrollmentStatus,
  Prisma,
} from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus, TemplateStatus } from "@nexaflow/shared";
import { z } from "zod";
import {
  getDripQueue,
  getQueueConnection,
  QueueNames,
  trackWorker,
  type DripJobData,
} from "../lib/queue";
import { sendWhatsAppTemplate } from "./whatsapp.service";
import { normalizeRecipientNumbers } from "./broadcastRecipients.service";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { canSendNow, recordSend } from "./sendThrottle.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import {
  ComplianceScope,
  complianceStopMessage,
  enforceCompliance,
  runComplianceCheck,
} from "./compliance.service";
import { isAuthenticationTemplate, normalizeHeaderType, variableNumbers } from "./whatsappTemplate.service";
import { assertAutomationWorkspaceAccess } from "./automationWorkspaceAccess.service";

// ----------------------------------------------------------------------------
// Step schema. A drip sequence is an ordered list of these. Stored as JSON
// on DripSequence.steps so we can iterate cheaply during dispatch.
// ----------------------------------------------------------------------------

export const dripStepSchema = z.object({
  // Delay (hours) BEFORE this step fires. Step 0's delay is the wait
  // between enrollment and the first send.
  delayHours: z.number().int().min(0).max(24 * 30),
  templateId: z.string().cuid(),
  languageCode: z.string().min(2).max(10).default("en_US"),
  // Optional ordered list of body-variable substitutions. The template
  // body is rendered with these positional params by Meta.
  bodyParams: z.array(z.string().max(400)).max(20).optional(),
});

export type DripStep = z.infer<typeof dripStepSchema>;

export const dripStepsSchema = z.array(dripStepSchema).min(1).max(20);

function parseSteps(steps: unknown): DripStep[] {
  const result = dripStepsSchema.safeParse(steps);
  if (!result.success) return [];
  return result.data;
}

// ----------------------------------------------------------------------------
// CRUD helpers
// ----------------------------------------------------------------------------

export const createDripSequenceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(800).optional(),
  trigger: z.nativeEnum(DripSequenceTrigger).default(DripSequenceTrigger.MANUAL),
  triggerTag: z.string().trim().min(1).max(80).optional(),
  // Empty allowed: the reference flow creates the campaign (name + uploaded
  // contacts) first, then authors steps in the visual builder.
  steps: z.array(dripStepSchema).max(20).default([]),
});

export const updateDripSequenceSchema = createDripSequenceSchema.extend({
  trigger: createDripSequenceSchema.shape.trigger.removeDefault(),
  steps: createDripSequenceSchema.shape.steps.removeDefault(),
})
  .partial()
  .extend({
    status: z.nativeEnum(DripSequenceStatus).optional(),
  });

const dripTemplateSelect = {
  id: true, name: true, status: true, bodyText: true, category: true, templateType: true,
  headerType: true, headerText: true, buttons: true, carousel: true,
} satisfies Prisma.WhatsAppTemplateSelect;
type DripTemplate = Prisma.WhatsAppTemplateGetPayload<{ select: typeof dripTemplateSelect }>;

function stepValidationError(step: DripStep, template: DripTemplate) {
  if (template.status !== TemplateStatus.APPROVED) return "Choose a WhatsApp template approved by Meta.";
  const header = normalizeHeaderType(template.headerType);
  const buttons = Array.isArray(template.buttons) ? template.buttons as Array<{ type?: string; urlType?: string; url?: string }> : [];
  if ((header !== "NONE" && header !== "TEXT") || variableNumbers(template.headerText ?? "").length > 0 ||
    isAuthenticationTemplate(template.category, template.templateType) ||
    (template.templateType && template.templateType !== "CUSTOM") ||
    (Array.isArray(template.carousel) && template.carousel.length > 0) ||
    buttons.some((button) => button?.type === "COPY_CODE" || button?.type === "OTP" || button?.type === "FLOW" ||
      (button?.type === "URL" && (button.urlType === "DYNAMIC" || (button.url ?? "").includes("{{"))))) {
    return "Choose a template that can be sent with body values alone.";
  }
  const variables = variableNumbers(template.bodyText);
  const values = step.bodyParams ?? [];
  if (variables.length !== values.length || variables.some((position, index) => position !== index + 1 || !values[index]?.trim())) {
    return "Enter a value for every numbered body variable.";
  }
  return null;
}

async function validateDripSteps(tenantId: string, steps: DripStep[], checkContent: boolean) {
  if (steps.length === 0) return;
  const templates = await prisma.whatsAppTemplate.findMany({
    where: { tenantId, id: { in: steps.map((step) => step.templateId) } },
    select: dripTemplateSelect,
  });
  const byId = new Map(templates.map((template) => [template.id, template]));
  for (const [index, step] of steps.entries()) {
    const template = byId.get(step.templateId);
    const problem = template ? stepValidationError(step, template) : "Select a template from this workspace.";
    if (problem) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Step ${index + 1}: ${problem}`);
  }
  if (checkContent) {
    for (const template of templates) {
      await enforceCompliance({ tenantId, scope: ComplianceScope.DRIP_STEP, content: template.bodyText, heuristicsOnly: true });
    }
  }
}

function triggerTagFor(trigger: DripSequenceTrigger, tag?: string | null) {
  if (trigger !== DripSequenceTrigger.TAG_ADDED) return null;
  if (!tag) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter the contact tag that starts this sequence.");
  return tag;
}

export async function createDripSequence(tenantId: string, input: z.infer<typeof createDripSequenceSchema>) {
  const triggerTag = triggerTagFor(input.trigger, input.triggerTag);
  await validateDripSteps(tenantId, input.steps, true);

  return prisma.dripSequence.create({
    data: {
      tenantId,
      name: input.name,
      description: input.description,
      trigger: input.trigger,
      triggerTag,
      steps: input.steps,
    },
  });
}

export async function updateDripSequence(
  tenantId: string,
  id: string,
  input: z.infer<typeof updateDripSequenceSchema>,
) {
  const existing = await prisma.dripSequence.findFirst({
    where: { id, tenantId },
  });
  if (!existing) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Drip sequence not found.");
  }

  const status = input.status ?? existing.status;
  const trigger = input.trigger ?? existing.trigger;
  const triggerTag = triggerTagFor(trigger, input.triggerTag ?? existing.triggerTag);
  const steps = input.steps ?? parseSteps(existing.steps);
  if (status === DripSequenceStatus.ACTIVE && steps.length === 0) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Add at least one message step before activating this sequence.");
  }
  if (input.steps !== undefined || (input.status === DripSequenceStatus.ACTIVE && existing.status !== DripSequenceStatus.ACTIVE)) {
    await validateDripSteps(tenantId, steps, true);
  }

  const data: Record<string, unknown> = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.description !== undefined) data.description = input.description;
  if (input.trigger !== undefined) data.trigger = input.trigger;
  if (input.trigger !== undefined || input.triggerTag !== undefined) data.triggerTag = triggerTag;
  if (input.steps !== undefined) data.steps = input.steps;
  if (input.status !== undefined) data.status = input.status;

  try {
    return await prisma.dripSequence.update({ where: { id, tenantId, updatedAt: existing.updatedAt }, data });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This sequence changed. Reload it before saving again.");
    }
    throw error;
  }
}

export async function listDripSequences(tenantId: string) {
  return prisma.dripSequence.findMany({
    where: { tenantId },
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    include: {
      _count: { select: { enrollments: true } },
    },
  });
}

export async function getDripSequence(tenantId: string, id: string) {
  const sequence = await prisma.dripSequence.findFirst({
    where: { id, tenantId },
    include: { _count: { select: { enrollments: true } } },
  });
  if (!sequence) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Drip sequence not found.");
  }
  return sequence;
}

// ----------------------------------------------------------------------------
// Enrollment
// ----------------------------------------------------------------------------

export async function enrollContact(args: {
  tenantId: string;
  sequenceId: string;
  contactId: string;
}) {
  await assertAutomationWorkspaceAccess(args.tenantId);
  const sequence = await prisma.dripSequence.findFirst({
    where: { id: args.sequenceId, tenantId: args.tenantId },
  });
  if (!sequence) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Drip sequence not found.");
  }
  if (sequence.status !== DripSequenceStatus.ACTIVE) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Drip sequence is not ACTIVE.",
    );
  }
  const steps = parseSteps(sequence.steps);
  if (steps.length === 0) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Drip sequence has no steps.",
    );
  }

  const contact = await prisma.contact.findFirst({
    where: { id: args.contactId, tenantId: args.tenantId },
    select: { id: true, optedOut: true },
  });
  if (!contact) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
  }
  if (contact.optedOut) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Contact has opted out; cannot enroll.",
    );
  }

  // A contact can have one enrollment in the same sequence, including past enrollments.
  const nextStepAt = new Date(Date.now() + steps[0].delayHours * 3600_000);
  return prisma.dripEnrollment.upsert({
    where: {
      sequenceId_contactId: {
        sequenceId: sequence.id,
        contactId: contact.id,
      },
    },
    update: {},
    create: {
      tenantId: args.tenantId,
      sequenceId: sequence.id,
      contactId: contact.id,
      currentStep: 0,
      status: DripEnrollmentStatus.RUNNING,
      nextStepAt,
    },
  });
}

export async function cancelEnrollment(args: {
  tenantId: string;
  enrollmentId: string;
}) {
  const enrollment = await prisma.dripEnrollment.findFirst({
    where: { id: args.enrollmentId, tenantId: args.tenantId },
  });
  if (!enrollment) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Enrollment not found.");
  }
  return prisma.dripEnrollment.update({
    where: { id: enrollment.id },
    data: { status: DripEnrollmentStatus.CANCELLED, nextStepAt: null },
  });
}

export async function listEnrollments(args: {
  tenantId: string;
  sequenceId: string;
}) {
  await getDripSequence(args.tenantId, args.sequenceId); // 404 check
  return prisma.dripEnrollment.findMany({
    where: { sequenceId: args.sequenceId, tenantId: args.tenantId },
    orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
    include: {
      contact: { select: { id: true, name: true, phoneNumber: true } },
    },
    take: 200,
  });
}

// ----------------------------------------------------------------------------
// Auto-enrollment hooks (slice 2). Called from contact-mutation paths to
// drop a contact into any sequence whose trigger matches. Both helpers are
// tolerant — a failure in this path should never block the contact write
// that called us. Worst case we log + drop.
// ----------------------------------------------------------------------------

async function safeEnroll(args: {
  tenantId: string;
  sequenceId: string;
  contactId: string;
  reason: string;
}): Promise<void> {
  try {
    await enrollContact(args);
  } catch (err) {
    console.warn(
      `[drip] auto-enroll skipped (${args.reason}) sequence=${args.sequenceId} contact=${args.contactId}: ${(err as Error).message}`,
    );
  }
}

/**
 * Bulk-enroll a list of raw phone numbers (from a CSV upload) into a drip
 * campaign: clean/dedupe the numbers, upsert a lightweight contact per number
 * (reusing existing by the unique tenantId+phoneNumber key), then enroll each.
 * Already-enrolled / opted-out contacts are skipped. Returns the counts.
 */
export async function bulkEnrollNumbers(
  tenantId: string,
  sequenceId: string,
  rawNumbers: unknown,
  opts: { allowDuplicates?: boolean } = {},
): Promise<{ requested: number; enrolled: number }> {
  const sequence = await getDripSequence(tenantId, sequenceId);
  const [firstStep] = parseSteps(sequence.steps);
  if (sequence.status !== DripSequenceStatus.ACTIVE || sequence.trigger !== DripSequenceTrigger.MANUAL || !firstStep) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Activate a manual sequence with at least one message step before importing contacts.");
  }
  const numbers = normalizeRecipientNumbers(rawNumbers, { allowDuplicates: opts.allowDuplicates }).map((number) => number.replace(/^\+/, ""));
  const unique = [...new Set(numbers)];
  const nextStepAt = new Date(Date.now() + firstStep.delayHours * 3600_000);
  let enrolled = 0;
  for (let offset = 0; offset < unique.length; offset += 500) {
    const batch = unique.slice(offset, offset + 500);
    const count = await prisma.$transaction(async (tx) => {
      const stillActive = await tx.dripSequence.findFirst({
        where: { id: sequenceId, tenantId, status: DripSequenceStatus.ACTIVE, updatedAt: sequence.updatedAt },
        select: { id: true },
      });
      if (!stillActive) throw new ApiError(ErrorCodes.CONFLICT, 409, "The sequence changed during import. Check its enrollments before retrying.");
      const phoneNumbers = batch.flatMap((digits) => [`+${digits}`, digits]);
      const findContacts = () => tx.contact.findMany({ where: { tenantId, phoneNumber: { in: phoneNumbers } },
        select: { id: true, phoneNumber: true, optedOut: true } });
      let contacts = await findContacts();
      const known = new Set(contacts.map((contact) => contact.phoneNumber.replace(/^\+/, "")));
      const missing = batch.filter((digits) => /^[1-9]\d{6,14}$/.test(digits) && !known.has(digits));
      if (missing.length > 0) {
        await tx.contact.createMany({ data: missing.map((digits) => ({ tenantId, phoneNumber: `+${digits}`, name: `+${digits}`, tags: [] })), skipDuplicates: true });
        contacts = await findContacts();
      }
      const optedOut = new Set<string>();
      const chosen = new Map<string, string>();
      for (const contact of contacts) {
        const digits = contact.phoneNumber.replace(/^\+/, "");
        if (contact.optedOut) optedOut.add(digits);
        if (!chosen.has(digits) || contact.phoneNumber.startsWith("+")) chosen.set(digits, contact.id);
      }
      // An existing enrollment on an older no-plus contact also prevents a second send.
      const existing = await tx.dripEnrollment.findMany({ where: { tenantId, sequenceId, contactId: { in: contacts.map((contact) => contact.id) } },
        select: { contact: { select: { phoneNumber: true } } } });
      const alreadyEnrolled = new Set(existing.map((row) => row.contact.phoneNumber.replace(/^\+/, "")));
      const data = Array.from(chosen).filter(([digits]) => !optedOut.has(digits) && !alreadyEnrolled.has(digits))
        .map(([, contactId]) => ({ tenantId, sequenceId, contactId, nextStepAt }));
      if (data.length === 0) return 0;
      const created = await tx.dripEnrollment.createMany({ data, skipDuplicates: true });
      return created.count;
    });
    enrolled += count;
  }
  return { requested: numbers.length, enrolled };
}

/**
 * Fires after a Contact (or batch) is created in the tenant. Enrolls each
 * contact in every ACTIVE sequence whose trigger=CONTACT_CREATED.
 *
 * Note: this runs synchronously inside the request that created the
 * contact. The work is O(sequences × contacts) DB writes; with sub-100
 * sequences per tenant and bulk imports already bounded by their batch
 * size, this is fine. If a tenant ever has a huge sequence catalog +
 * bulk-imports, move this onto its own queue.
 */
export async function enrollContactsForCreatedTrigger(
  tenantId: string,
  contactIds: string[],
): Promise<void> {
  if (contactIds.length === 0) return;
  const sequences = await prisma.dripSequence.findMany({
    where: {
      tenantId,
      status: DripSequenceStatus.ACTIVE,
      trigger: DripSequenceTrigger.CONTACT_CREATED,
    },
    select: { id: true },
  });
  if (sequences.length === 0) return;
  for (const seq of sequences) {
    for (const contactId of contactIds) {
      await safeEnroll({
        tenantId,
        sequenceId: seq.id,
        contactId,
        reason: "CONTACT_CREATED",
      });
    }
  }
}

/**
 * Fires after a Contact's tags array gained new entries. Enrolls the
 * contact in every ACTIVE sequence whose trigger=TAG_ADDED + triggerTag
 * matches one of the newly-added tags.
 */
export async function enrollContactForAddedTags(args: {
  tenantId: string;
  contactId: string;
  addedTags: string[];
}): Promise<void> {
  if (args.addedTags.length === 0) return;
  const sequences = await prisma.dripSequence.findMany({
    where: {
      tenantId: args.tenantId,
      status: DripSequenceStatus.ACTIVE,
      trigger: DripSequenceTrigger.TAG_ADDED,
      triggerTag: { in: args.addedTags },
    },
    select: { id: true, triggerTag: true },
  });
  if (sequences.length === 0) return;
  for (const seq of sequences) {
    await safeEnroll({
      tenantId: args.tenantId,
      sequenceId: seq.id,
      contactId: args.contactId,
      reason: `TAG_ADDED:${seq.triggerTag}`,
    });
  }
}

// ----------------------------------------------------------------------------
// Dispatch — fires the current step for one enrollment, then schedules the
// next or marks COMPLETED.
// ----------------------------------------------------------------------------

export async function processEnrollment(enrollmentId: string): Promise<void> {
  const enrollment = await prisma.dripEnrollment.findUnique({
    where: { id: enrollmentId },
    include: {
      sequence: { select: { id: true, status: true, steps: true } },
      contact: { select: { id: true, phoneNumber: true, optedOut: true } },
    },
  });
  if (!enrollment) return;
  if (enrollment.status !== DripEnrollmentStatus.RUNNING) return;
  if (enrollment.sequence.status !== DripSequenceStatus.ACTIVE) return;
  if (enrollment.contact.optedOut) {
    await prisma.dripEnrollment.update({
      where: { id: enrollment.id },
      data: {
        status: DripEnrollmentStatus.CANCELLED,
        nextStepAt: null,
        lastError: "Contact opted out.",
      },
    });
    return;
  }

  const stopBeforeSend = (lastError: string) => prisma.dripEnrollment.updateMany({ where: {
    id: enrollment.id, tenantId: enrollment.tenantId, status: DripEnrollmentStatus.RUNNING,
    currentStep: enrollment.currentStep, sequenceId: enrollment.sequence.id, contactId: enrollment.contact.id,
  }, data: { status: DripEnrollmentStatus.FAILED, nextStepAt: null, lastError } });
  try {
    await assertAutomationWorkspaceAccess(enrollment.tenantId);
  } catch {
    await stopBeforeSend("The business workspace, partner or WhatsApp automation access is unavailable.");
    return;
  }

  const steps = parseSteps(enrollment.sequence.steps);
  const step = steps[enrollment.currentStep];
  if (!step) {
    // Sequence shape changed under us — nothing left to do.
    await prisma.dripEnrollment.update({
      where: { id: enrollment.id },
      data: { status: DripEnrollmentStatus.COMPLETED, nextStepAt: null },
    });
    return;
  }

  // Load the template + tenant in a single hop (audience+billing checks).
  const tenant = await prisma.tenant.findUnique({
    where: { id: enrollment.tenantId },
  });
  if (!tenant || !tenant.wabaPhoneNumber || !tenant.wabaAccessToken) {
    await prisma.dripEnrollment.update({
      where: { id: enrollment.id },
      data: {
        status: DripEnrollmentStatus.FAILED,
        nextStepAt: null,
        lastError: "Tenant has no WABA connection.",
      },
    });
    return;
  }
  const accessToken = decryptTokenIfNeeded(tenant.wabaAccessToken);
  if (!accessToken) {
    await prisma.dripEnrollment.update({
      where: { id: enrollment.id },
      data: {
        status: DripEnrollmentStatus.FAILED,
        nextStepAt: null,
        lastError: "Tenant WABA token decrypt failed.",
      },
    });
    return;
  }

  const template = await prisma.whatsAppTemplate.findFirst({
    where: { id: step.templateId, tenantId: enrollment.tenantId },
  });
  const templateError = template ? stepValidationError(step, template) : "The selected template is no longer available in this workspace.";
  if (!template || templateError) {
    await prisma.dripEnrollment.update({
      where: { id: enrollment.id },
      data: {
        status: DripEnrollmentStatus.FAILED,
        nextStepAt: null,
        lastError: templateError,
      },
    });
    return;
  }

  const compliance = await runComplianceCheck({
    tenantId: enrollment.tenantId,
    scope: ComplianceScope.DRIP_STEP,
    refId: enrollment.id,
    content: template.bodyText,
    useAi: true,
  });
  if (!compliance.decision.allowed) {
    await prisma.dripEnrollment.update({
      where: { id: enrollment.id },
      data: {
        status: DripEnrollmentStatus.FAILED,
        nextStepAt: null,
        lastError: complianceStopMessage(compliance),
      },
    });
    return;
  }

  // Send-rate gate (per-tenant, per-phone). If we're throttled, defer
  // 60s and let the scan pick us up again.
  const throttleOpts = { phoneNumberId: tenant.wabaPhoneNumber };
  const gate = await canSendNow(enrollment.tenantId, throttleOpts);
  if (!gate.allowed) {
    const deferMs = gate.retryAfterMs ?? 60_000;
    await prisma.dripEnrollment.update({
      where: { id: enrollment.id },
      data: { nextStepAt: new Date(Date.now() + deferMs) },
    });
    return;
  }

  const billing = await resolveWhatsAppMessageBilling(enrollment.tenantId, {
    phoneNumberId: tenant.wabaPhoneNumber,
    accessToken,
  });

  // Billing — if the wallet won't cover the cost, mark FAILED rather
  // than retry forever (operator will see lastError and recharge).
  try {
    await assertCanAffordMessage(enrollment.tenantId, billing);
  } catch (err) {
    await prisma.dripEnrollment.update({
      where: { id: enrollment.id },
      data: {
        status: DripEnrollmentStatus.FAILED,
        nextStepAt: null,
        lastError: (err as Error).message,
      },
    });
    return;
  }

  try {
    await assertAutomationWorkspaceAccess(enrollment.tenantId);
    const current = await prisma.dripEnrollment.findFirst({ where: {
      id: enrollment.id, tenantId: enrollment.tenantId, status: DripEnrollmentStatus.RUNNING,
      currentStep: enrollment.currentStep, sequenceId: enrollment.sequence.id, contactId: enrollment.contact.id,
      sequence: { tenantId: enrollment.tenantId, status: DripSequenceStatus.ACTIVE },
      contact: { tenantId: enrollment.tenantId, optedOut: false, phoneNumber: enrollment.contact.phoneNumber },
      tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }],
        wabaPhoneNumber: tenant.wabaPhoneNumber, wabaAccessToken: tenant.wabaAccessToken },
    }, select: { id: true, sequence: { select: { steps: true } } } });
    if (!current || JSON.stringify(current.sequence.steps) !== JSON.stringify(enrollment.sequence.steps)) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The saved sequence, recipient or WhatsApp connection changed before dispatch.");
    }
  } catch {
    await stopBeforeSend("The workspace, automation access, sequence, recipient or WhatsApp connection changed before dispatch.");
    return;
  }
  let metaMessageId: string | null = null;
  try {
    metaMessageId = await sendWhatsAppTemplate({
      ...billing,
      tenantId: enrollment.tenantId,
      phoneNumberId: tenant.wabaPhoneNumber,
      accessToken,
      to: enrollment.contact.phoneNumber.replace(/^\+/, ""),
      templateName: template.name,
      languageCode: step.languageCode ?? template.language ?? "en_US",
      bodyParams: step.bodyParams,
    });
    await recordSend(enrollment.tenantId, throttleOpts);
    await debitMessage(enrollment.tenantId, metaMessageId, {
      ...billing,
      reason: `DripSequence ${enrollment.sequence.id} step ${enrollment.currentStep + 1}`,
    });
  } catch (err) {
    await prisma.dripEnrollment.update({
      where: { id: enrollment.id },
      data: {
        failedCount: { increment: 1 },
        status: DripEnrollmentStatus.FAILED,
        nextStepAt: null,
        lastError: (err as Error).message,
      },
    });
    return;
  }

  // Mirror the campaign service: upsert the conversation + log the message
  // so the inbox shows the drip-driven send in context.
  try {
    const existingConvo = await prisma.conversation.findFirst({
      where: {
        tenantId: enrollment.tenantId,
        contactId: enrollment.contact.id,
        isActive: true,
      },
      select: { id: true },
    });
    const convo = existingConvo
      ? await prisma.conversation.update({
          where: { id: existingConvo.id },
          data: { lastMessageAt: new Date() },
        })
      : await prisma.conversation.create({
          data: {
            tenantId: enrollment.tenantId,
            contactId: enrollment.contact.id,
            isActive: true,
            lastMessageAt: new Date(),
          },
        });
    await prisma.message.create({
      data: {
        conversationId: convo.id,
        direction: MessageDirection.OUTBOUND,
        status: MessageStatus.SENT,
        content: template.bodyText,
        templateId: template.id,
        metaMessageId,
      },
    });
  } catch (err) {
    // Non-fatal: the send succeeded, only the inbox log failed.
    console.error(
      `[drip:${enrollment.id}] message log failed:`,
      (err as Error).message,
    );
  }

  const nextIndex = enrollment.currentStep + 1;
  const isFinal = nextIndex >= steps.length;
  const data: Record<string, unknown> = {
    currentStep: nextIndex,
    sentCount: { increment: 1 },
    lastStepAt: new Date(),
    lastError: null,
  };
  if (isFinal) {
    data.status = DripEnrollmentStatus.COMPLETED;
    data.nextStepAt = null;
  } else {
    const nextDelayMs = steps[nextIndex].delayHours * 3600_000;
    data.nextStepAt = new Date(Date.now() + nextDelayMs);
  }
  await prisma.dripEnrollment.update({
    where: { id: enrollment.id },
    data,
  });
}

async function scanDueEnrollments(): Promise<number> {
  const due = await prisma.dripEnrollment.findMany({
    where: {
      status: DripEnrollmentStatus.RUNNING,
      nextStepAt: { lte: new Date() },
      sequence: { status: DripSequenceStatus.ACTIVE },
    },
    select: { id: true },
    // Keep batch size bounded so one scan can finish under the next tick.
    take: 200,
  });
  for (const row of due) {
    try {
      await processEnrollment(row.id);
    } catch (err) {
      // Defensive: never let one bad enrollment kill the scan.
      console.error(
        `[drip-worker] processEnrollment(${row.id}) threw:`,
        (err as Error).message,
      );
    }
  }
  return due.length;
}

// ----------------------------------------------------------------------------
// Worker lifecycle — single BullMQ scheduler that pings every minute and
// processes due enrollments. Hosting is the same as the campaign worker.
// ----------------------------------------------------------------------------

const SCAN_INTERVAL_MS = 60_000;
const SCAN_JOB_NAME = "scan";

let dripWorker: Worker<DripJobData> | null = null;

export async function startDripWorker(): Promise<void> {
  if (dripWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn(
      "[drip-worker] database unavailable; worker not started. Start Postgres and restart the API.",
    );
    return;
  }

  const q = getDripQueue();
  try {
    await q.removeJobScheduler(SCAN_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SCAN_JOB_NAME,
      { every: SCAN_INTERVAL_MS },
      { name: SCAN_JOB_NAME, data: { kind: "scan" } },
    );
  } catch (err) {
    console.warn(
      "[drip-worker] could not register scan scheduler (Redis unavailable?)",
      (err as Error).message,
    );
    return;
  }

  dripWorker = new Worker<DripJobData>(
    QueueNames.DRIP_DISPATCH,
    async (job) => {
      if (job.name === SCAN_JOB_NAME) {
        const processed = await scanDueEnrollments();
        return { processed };
      }
      return { skipped: true };
    },
    { connection: getQueueConnection(), concurrency: 1 },
  );

  dripWorker.on("failed", (job, err) => {
    console.error(
      `[drip-worker] job ${job?.id} (${job?.name}) failed:`,
      err.message,
    );
  });

  trackWorker(dripWorker);
}

export function stopDripWorker(): void {
  if (!dripWorker) return;
  void dripWorker.close();
  dripWorker = null;
}
