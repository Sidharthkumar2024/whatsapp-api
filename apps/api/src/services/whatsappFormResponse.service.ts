import { prisma, type Prisma } from "@nexaflow/db";
import { readFormQuestions, type FormQuestion } from "./whatsappForm.service";
import { emitToTenant } from "../lib/realtime";
import { emitWebhookEvent } from "./webhook.service";
import { executeFlowRun } from "./flow/engine";
import { findFlowVersion } from "./flow/flowVersions.service";
import { dispatchFlowTriggers } from "./flow/flowTrigger.service";
import { fieldName } from "./whatsappFlowJson";
import { mappedContactValue } from "./whatsappFormMapping";
import { withWhatsAppConversationTransaction } from "./whatsappConversation.service";

// =====================================================================
// Inbound WhatsApp Form submissions. When a user submits a Flow (form), Meta
// delivers an inbound `interactive.nfm_reply` whose `response_json` carries the
// answers keyed by `q_<questionId>` plus the `flow_token` we minted at send
// time. We correlate on that token, resolve choice indices back to labels, and
// store the answers on the WhatsAppFormResponse row. Pure helpers are unit-
// tested; handleFormSubmission is the fire-and-forget webhook entrypoint.
// =====================================================================

interface AnswerValue {
  label: string;
  value: string | string[];
}

/** Pure: parse Meta's response_json string. Returns the flow_token (if any)
 *  and the remaining answer fields keyed by their Flow component name. */
export function parseNfmReply(responseJson: string): {
  flowToken: string | null;
  fields: Record<string, unknown>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(responseJson);
  } catch {
    return { flowToken: null, fields: {} };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { flowToken: null, fields: {} };
  }
  const obj = parsed as Record<string, unknown>;
  const flowToken = typeof obj.flow_token === "string" ? obj.flow_token : null;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "flow_token") continue;
    fields[k] = v;
  }
  return { flowToken, fields };
}

/** Map a choice data-source index (or index array) back to option label(s).
 *  Meta returns the selected `id`s ("0", "2", ...) which are the option's
 *  position in the question's options list. Falls back to the raw value when
 *  it isn't a resolvable index. */
function resolveChoice(
  raw: unknown,
  options: string[] | undefined,
): string | string[] {
  const opts = options ?? [];
  const mapOne = (val: unknown): string => {
    const s = String(val);
    const idx = Number(s);
    if (Number.isInteger(idx) && idx >= 0 && idx < opts.length) return opts[idx];
    return s;
  };
  if (Array.isArray(raw)) return raw.map(mapOne);
  return mapOne(raw);
}

/** Pure: turn the raw Flow fields into { [questionId]: { label, value } },
 *  resolving choice indices to labels. */
export function resolveAnswers(
  questions: FormQuestion[],
  fields: Record<string, unknown>,
): Record<string, AnswerValue> {
  const out: Record<string, AnswerValue> = {};
  for (const q of questions) {
    if (q.type === "CAPTION") continue; // display-only, never collected
    const key = fieldName(q.id);
    if (!(key in fields)) continue;
    const raw = fields[key];
    const isChoice =
      q.type === "MULTIPLE_CHOICE" || q.type === "CHECKBOXES" || q.type === "DROPDOWN";
    const value = isChoice
      ? resolveChoice(raw, q.options)
      : Array.isArray(raw)
        ? raw.map((v) => String(v))
        : String(raw ?? "");
    out[q.id] = { label: q.label || q.type, value };
  }
  return out;
}

/** Flatten { [id]: { label, value } } → { [label]: value } for easy
 *  interpolation ({{formAnswers.Name}}) and CONDITION branching in flows. */
export function answersByLabel(
  answers: Record<string, AnswerValue>,
): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const { label, value } of Object.values(answers)) {
    if (label) out[label] = value;
  }
  return out;
}

async function mapContactAnswers(
  tx: Prisma.TransactionClient,
  tenantId: string,
  contactId: string,
  questions: FormQuestion[],
  fields: Record<string, unknown>,
) {
  const targets = await tx.customAttribute.findMany({
    where: { tenantId, appliesTo: "CONTACT", id: { in: questions.map((question) => question.contactAttributeId!) } },
    select: { id: true, key: true, type: true, options: true },
  });
  const targetById = new Map(targets.map((target) => [target.id, target]));
  const updates = new Map<string, string | number | boolean>();
  for (const question of questions) {
    const target = targetById.get(question.contactAttributeId!);
    if (!target) continue;
    const value = mappedContactValue(question, target, fields[fieldName(question.id)]);
    if (value !== null) updates.set(target.key, value);
  }
  if (!updates.size) return;

  const where = { tenantId, id: contactId };
  const contact = await tx.contact.findFirst({ where, select: { customFields: true } });
  if (!contact) return;
  let current: unknown;
  try {
    current = JSON.parse(contact.customFields ?? "{}");
  } catch {
    return;
  }
  if (!current || typeof current !== "object" || Array.isArray(current)) return;
  const saved = current as Record<string, unknown>;
  if ([...updates].every(([key, value]) => saved[key] === value)) return;
  const customFields = JSON.stringify({ ...saved, ...Object.fromEntries(updates) });
  await tx.contact.updateMany({ where, data: { customFields } });
}

async function claimMappedSubmission(
  claim: Prisma.WhatsAppFormResponseUpdateManyArgs,
  tenantId: string,
  contactId: string,
  questions: FormQuestion[],
  fields: Record<string, unknown>,
) {
  // Claim and merge in one transaction. Concurrent submissions to the same
  // contact retry with its latest custom fields, preserving unrelated values.
  return withWhatsAppConversationTransaction(async (tx) => {
    const result = await tx.whatsAppFormResponse.updateMany(claim);
    if (result.count) await mapContactAnswers(tx, tenantId, contactId, questions, fields);
    return result;
  });
}

/**
 * Handle an inbound form submission. Fire-and-forget from the webhook (the 200
 * is already sent). Correlates on flow_token, verifies tenant ownership, stores
 * answers idempotently, emits realtime + outbound webhook, and resumes a
 * waiting chatbot run if the send came from a SEND_FORM node.
 */
export async function handleFormSubmission(args: {
  tenantId: string;
  contactId?: string;
  conversationId?: string;
  responseJson: string;
}): Promise<void> {
  const { flowToken, fields } = parseNfmReply(args.responseJson);
  if (!flowToken) {
    console.warn("[whatsapp:form-reply] nfm_reply without a flow_token; ignoring.");
    return;
  }

  const row = await prisma.whatsAppFormResponse.findUnique({ where: { flowToken } });
  if (!row) {
    console.warn("[whatsapp:form-reply] no response row for submitted token; ignoring.");
    return;
  }
  // Tenant isolation: the token alone is never trusted — it must belong to the
  // tenant the webhook resolved.
  if (row.tenantId !== args.tenantId) {
    console.warn("[whatsapp:form-reply] token/tenant mismatch; ignoring.");
    return;
  }
  if (row.contactId && args.contactId && row.contactId !== args.contactId) {
    console.warn("[whatsapp:form-reply] token/contact mismatch; ignoring.");
    return;
  }

  const form = await prisma.whatsAppForm.findFirst({
    where: { id: row.formId, tenantId: row.tenantId },
    select: { questions: true, status: true, metaFlowId: true },
  });
  const questions = readFormQuestions(form?.questions);
  const answers = resolveAnswers(questions, fields);
  const formAnswers = answersByLabel(answers);

  // Idempotent claim: only the first SENT→SUBMITTED transition writes answers.
  const claimArgs = {
    where: { id: row.id, tenantId: row.tenantId, status: "SENT" },
    data: {
      status: "SUBMITTED",
      answers: answers as unknown as object,
      raw: fields as unknown as object,
      submittedAt: new Date(),
    },
  };
  const mapped = questions.filter((question) => question.contactAttributeId);
  const claim = form?.status === "PUBLISHED" && form.metaFlowId && mapped.length &&
      row.contactId && row.contactId === args.contactId
    ? await claimMappedSubmission(claimArgs, row.tenantId, row.contactId, mapped, fields)
    : await prisma.whatsAppFormResponse.updateMany(claimArgs);
  if (claim.count === 0) {
    // Already handled (webhook replay / double delivery). No-op.
    return;
  }

  try {
    emitToTenant(row.tenantId, "form:submitted", {
      formId: row.formId,
      responseId: row.id,
      contactId: row.contactId,
      conversationId: row.conversationId,
    });
  } catch {
    // Realtime is best-effort.
  }
  void emitWebhookEvent(row.tenantId, "FORM_SUBMITTED", {
    formId: row.formId,
    responseId: row.id,
    contactId: row.contactId,
    conversationId: row.conversationId,
    answers: formAnswers,
  }).catch(() => undefined);

  // A form sent by a waiting chatbot belongs to that run. The standalone
  // trigger is for submissions sent without a waiting run.
  if (row.flowRunId) {
    await resumeFormWaitingRun(
      { id: row.id, tenantId: row.tenantId, flowRunId: row.flowRunId, flowToken },
      answers,
    );
  } else if (row.contactId) {
    void dispatchFlowTriggers({
      tenantId: row.tenantId,
      trigger: "form_submitted",
      contactId: row.contactId,
      conversationId: row.conversationId,
      initialVars: { formId: row.formId, formResponseId: row.id, formAnswers },
    });
  }
}

/**
 * Resume a chatbot flow run parked on a SEND_FORM node once its form is
 * submitted. Modeled on resumeWaitingFlowRuns: atomic WAITING→RUNNING claim,
 * inject the submitted answers into the run context, then continue execution.
 */
export async function resumeFormWaitingRun(
  row: { id: string; tenantId: string; flowRunId: string; flowToken: string },
  answers: Record<string, AnswerValue>,
): Promise<void> {
  try {
    const run = await prisma.flowRun.findFirst({
      where: { id: row.flowRunId, tenantId: row.tenantId, status: "WAITING" },
      select: { id: true, currentNodeId: true, flowId: true, flowVersion: true, context: true },
    });
    if (!run || !run.currentNodeId) return;

    const flow = run.flowVersion != null ? await findFlowVersion(row.tenantId, run.flowId, run.flowVersion) : await prisma.chatbotFlow.findFirst({
      where: { id: run.flowId, tenantId: row.tenantId },
      select: { nodes: true },
    });
    if (!flow) return;

    let nodes: Array<{ id: string; type: string; next?: string }>;
    try {
      nodes = JSON.parse(flow.nodes) as Array<{ id: string; type: string; next?: string }>;
    } catch {
      return;
    }
    const waitNode = nodes.find((n) => n.id === run.currentNodeId);
    if (waitNode?.type !== "SEND_FORM") return;

    let vars: Record<string, unknown> = {};
    try {
      vars = JSON.parse(run.context) as Record<string, unknown>;
    } catch {
      vars = {};
    }
    // Only resume the run that was waiting on THIS form token.
    if (vars.awaitingFormToken && vars.awaitingFormToken !== row.flowToken) return;
    vars.formSubmitted = true;
    vars.formAnswers = answersByLabel(answers);
    vars.waitingForReply = false;
    delete vars.awaitingFormToken;

    const claim = await prisma.flowRun.updateMany({
      where: { id: run.id, tenantId: row.tenantId, status: "WAITING", currentNodeId: run.currentNodeId, context: run.context },
      data: {
        status: waitNode.next ? "RUNNING" : "COMPLETED",
        currentNodeId: waitNode.next ?? null,
        resumeAt: null,
        context: JSON.stringify(vars),
        ...(waitNode.next ? {} : { completedAt: new Date() }),
      },
    });
    if (claim.count === 0) return;
    if (waitNode.next) await executeFlowRun(run.id);
  } catch (err) {
    console.error("[whatsapp:form-reply:resume]", err);
  }
}

export interface FormResponseListItem {
  id: string;
  contactId: string | null;
  contactName: string | null;
  contactPhone: string | null;
  status: string;
  answers: Record<string, AnswerValue>;
  submittedAt: string | null;
  sentAt: string;
}

/** List a form's responses, newest submission first. Always tenant-scoped. */
export async function listFormResponses(
  tenantId: string,
  formId: string,
  opts: { page?: number; pageSize?: number } = {},
): Promise<{ items: FormResponseListItem[]; total: number; page: number; pageSize: number }> {
  const page = Math.max(1, opts.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 25));

  const where = { tenantId, formId };
  const [rows, total] = await Promise.all([
    prisma.whatsAppFormResponse.findMany({
      where,
      orderBy: [{ submittedAt: "desc" }, { sentAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.whatsAppFormResponse.count({ where }),
  ]);

  const contactIds = [...new Set(rows.map((r) => r.contactId).filter((v): v is string => !!v))];
  const contacts = contactIds.length
    ? await prisma.contact.findMany({
        where: { tenantId, id: { in: contactIds } },
        select: { id: true, name: true, phoneNumber: true },
      })
    : [];
  const contactMap = new Map(contacts.map((c) => [c.id, c]));

  const items: FormResponseListItem[] = rows.map((r) => {
    const c = r.contactId ? contactMap.get(r.contactId) : undefined;
    return {
      id: r.id,
      contactId: r.contactId,
      contactName: c?.name ?? null,
      contactPhone: c?.phoneNumber ?? null,
      status: r.status,
      answers: (r.answers as unknown as Record<string, AnswerValue>) ?? {},
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      sentAt: r.sentAt.toISOString(),
    };
  });

  return { items, total, page, pageSize };
}
