import crypto from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { buildFlowJson, fieldName, overfullScreen } from "./whatsappFlowJson";
import { MetaFormPublicationUnconfirmed, syncFormToMeta } from "./whatsappFlowsApi.service";
import { supportsContactMapping } from "./whatsappFormMapping";

// =====================================================================
// WhatsApp Forms store either a legacy question list or ordered screens in the
// same JSON column. Drafts can be incomplete. Published Meta forms keep their
// field definitions so older response tokens still resolve their original fields.
// =====================================================================

export const FORM_QUESTION_TYPES = [
  "SHORT_ANSWER", // → Flow TextInput (text)
  "PARAGRAPH", // → TextArea
  "MULTIPLE_CHOICE", // → RadioButtonsGroup (single choice)
  "CHECKBOXES", // → CheckboxGroup (multiple choice)
  "DROPDOWN", // → Dropdown
  "DATE", // → DatePicker
  "NUMBER", // → TextInput (number)
  "EMAIL", // → TextInput (email)
  "PHONE", // → TextInput (phone)
  "PASSWORD", // → TextInput (password)
  "CAPTION", // → TextCaption (display-only, no input)
] as const;
export type FormQuestionType = (typeof FORM_QUESTION_TYPES)[number];

const CHOICE_TYPES: FormQuestionType[] = ["MULTIPLE_CHOICE", "CHECKBOXES", "DROPDOWN"];
/** Display-only components (no input value, no required flag). */
export const DISPLAY_TYPES: FormQuestionType[] = ["CAPTION"];
const MAX_QUESTIONS = 50;
const MAX_OPTIONS = 20;
export const MAX_FORM_SCREENS = 10;
export const FORM_SCREEN_ID = /^[A-Z][A-Z_]{0,49}$/;

export interface FormQuestion {
  id: string;
  type: FormQuestionType;
  label: string;
  required: boolean;
  placeholder?: string;
  options?: string[];
  contactAttributeId?: string;
}

export interface FormScreen {
  id: string;
  title: string;
  buttonLabel?: string;
  questions: FormQuestion[];
}

type FormScreenInput = Omit<FormScreen, "questions"> & { questions: unknown };

function dedupeOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const t = v.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t.slice(0, 60));
    if (out.length >= MAX_OPTIONS) break;
  }
  return out;
}

/** Pure: coerce raw input into a clean question list (drops unknown types). */
export function normalizeQuestions(raw: unknown): FormQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: FormQuestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const type = String(obj.type ?? "").toUpperCase() as FormQuestionType;
    if (!FORM_QUESTION_TYPES.includes(type)) continue;
    const q: FormQuestion = {
      id: typeof obj.id === "string" && obj.id ? obj.id : crypto.randomUUID(),
      type,
      label: typeof obj.label === "string" ? obj.label.trim().slice(0, 160) : "",
      required: Boolean(obj.required),
    };
    if (typeof obj.placeholder === "string" && obj.placeholder.trim()) {
      q.placeholder = obj.placeholder.trim().slice(0, 80);
    }
    if (CHOICE_TYPES.includes(type)) {
      q.options = dedupeOptions(obj.options);
    }
    if (typeof obj.contactAttributeId === "string" && obj.contactAttributeId.trim()) {
      q.contactAttributeId = obj.contactAttributeId.trim();
    }
    out.push(q);
    if (out.length >= MAX_QUESTIONS) break;
  }
  return out;
}

export function normalizeScreens(screens: FormScreenInput[]): FormScreen[] {
  return screens.map(({ id, title, buttonLabel, questions }) => ({
    id,
    title: title.trim(),
    ...(buttonLabel?.trim() ? { buttonLabel: buttonLabel.trim() } : {}),
    questions: normalizeQuestions(questions),
  }));
}

export function readFormScreens(raw: unknown): FormScreen[] | undefined {
  if (!raw || typeof raw !== "object" || !("screens" in raw) || !Array.isArray(raw.screens)) return undefined;
  return normalizeScreens(raw.screens as FormScreen[]);
}

export function readFormQuestions(raw: unknown): FormQuestion[] {
  return readFormScreens(raw)?.flatMap((screen) => screen.questions) ?? normalizeQuestions(raw);
}

// WhatsApp's business policy forbids asking for these. "Last 4 digits" is fine.
const SENSITIVE_REQUEST = /\b(aadhaa?r|cvv|cvc|otp|one[- ]time (?:password|code)|(?:atm|upi|card|bank|net ?banking) (?:pin|password)|(?:credit|debit|atm|bank|payment) card (?:number|no|details?)|bank account (?:number|no|details?)|account number|pan (?:card|number|no)|passport (?:number|no)|social security|ssn|voter id|driving licen[cs]e (?:number|no))\b/i;

export function asksForSensitiveData(text: string): boolean {
  return SENSITIVE_REQUEST.test(text) && !/\b(?:last (?:4|four)|do not|don['’]t|never)\b/i.test(text);
}

/** Pure: strict validation for publishing. Returns violations ([] = valid). */
export function validateForm(name: string, questions: FormQuestion[]): string[] {
  const errs: string[] = [];
  const fieldNames = new Set<string>();
  if (!name?.trim()) errs.push("Form name is required.");
  if (questions.length === 0) errs.push("Add at least one question.");
  questions.forEach((q, i) => {
    if (!q.label?.trim()) errs.push(`Question ${i + 1} needs a label.`);
    if (CHOICE_TYPES.includes(q.type) && (q.options?.length ?? 0) < 2) {
      errs.push(`Question ${i + 1} ("${q.label || q.type}") needs at least 2 options.`);
    }
    if (DISPLAY_TYPES.includes(q.type)) return;
    if (asksForSensitiveData(`${q.label} ${q.placeholder ?? ""}`)) {
      errs.push(`WhatsApp does not allow asking for card, bank, ID or one-time code details. Change question ${i + 1} ("${q.label}").`);
    }
    const key = fieldName(q.id);
    if (fieldNames.has(key)) errs.push(`Field "${q.label}" shares a response key with another field.`);
    fieldNames.add(key);
  });
  return errs;
}

function validateScreens(screens: FormScreen[]): string[] {
  const errors: string[] = [];
  const screenIds = new Set<string>();
  for (const screen of screens) {
    if (!FORM_SCREEN_ID.test(screen.id) || screen.id === "SUCCESS" || screenIds.has(screen.id)) {
      errors.push(`Screen ID "${screen.id}" must be unique and use capital letters and underscores.`);
    }
    screenIds.add(screen.id);
    if (!screen.title.trim()) errors.push(`Screen ${screen.id} needs a title.`);
    if (!screen.questions.length) errors.push(`Screen ${screen.id} needs at least one field.`);
  }
  return errors;
}

export interface FormPublic {
  id: string;
  name: string;
  description: string | null;
  status: string;
  questions: FormQuestion[];
  screens?: FormScreen[];
  metaFlowId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface FormRow {
  id: string;
  name: string;
  description: string | null;
  status: string;
  questions: unknown;
  metaFlowId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toPublic(row: FormRow): FormPublic {
  const screens = readFormScreens(row.questions);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    questions: screens?.flatMap((screen) => screen.questions) ?? normalizeQuestions(row.questions),
    ...(screens ? { screens } : {}),
    metaFlowId: row.metaFlowId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface FormInput {
  name: string;
  description?: string | null;
  questions?: unknown;
  screens?: FormScreenInput[];
}

function formContent(input: { questions?: unknown; screens?: FormScreenInput[] }): Prisma.InputJsonValue {
  const content = input.screens ? { screens: normalizeScreens(input.screens) } : normalizeQuestions(input.questions);
  return content as unknown as Prisma.InputJsonValue;
}

async function validateContactMappings(tenantId: string, questions: FormQuestion[], db: Pick<Prisma.TransactionClient, "customAttribute"> = prisma) {
  const mapped = questions.filter((question) => question.contactAttributeId);
  if (!mapped.length) return;

  const ids = mapped.map((question) => question.contactAttributeId!);
  if (new Set(ids).size !== ids.length) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Each contact field can be mapped to only one question.");
  }
  const keys = questions.filter((question) => !DISPLAY_TYPES.includes(question.type)).map((question) => fieldName(question.id));
  if (mapped.some((question) => keys.filter((key) => key === fieldName(question.id)).length !== 1)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Mapped questions must have unique response keys.");
  }

  const targets = await db.customAttribute.findMany({
    where: { tenantId, appliesTo: "CONTACT", id: { in: ids } },
    select: { id: true, type: true },
  });
  const typeById = new Map(targets.map(({ id, type }) => [id, type]));
  for (const question of mapped) {
    const targetType = typeById.get(question.contactAttributeId!);
    if (!targetType || !supportsContactMapping(question, targetType)) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a compatible contact custom field for each mapped question.");
    }
  }
}

export async function createForm(
  tenantId: string,
  input: FormInput,
  { id, db = prisma }: { id?: string; db?: Pick<Prisma.TransactionClient, "whatsAppForm" | "customAttribute"> } = {},
): Promise<FormPublic> {
  const questions = formContent(input);
  await validateContactMappings(tenantId, readFormQuestions(questions), db);
  const row = await db.whatsAppForm.create({
    data: {
      ...(id ? { id } : {}),
      tenantId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      questions,
    },
  });
  return toPublic(row);
}

export async function listForms(tenantId: string): Promise<Array<FormPublic & { responseCount: number }>> {
  const [rows, counts] = await Promise.all([
    prisma.whatsAppForm.findMany({ where: { tenantId }, orderBy: { updatedAt: "desc" } }),
    prisma.whatsAppFormResponse.groupBy({
      by: ["formId"],
      where: { tenantId, status: "SUBMITTED" },
      _count: { _all: true },
    }),
  ]);
  const countByForm = new Map(counts.map((entry) => [entry.formId, entry._count._all]));
  return rows.map((row) => ({ ...toPublic(row), responseCount: countByForm.get(row.id) ?? 0 }));
}

async function findScoped(tenantId: string, id: string): Promise<FormRow> {
  const row = await prisma.whatsAppForm.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Form not found.");
  }
  return row;
}

export async function getForm(tenantId: string, id: string): Promise<FormPublic> {
  return toPublic(await findScoped(tenantId, id));
}

export interface UpdateFormInput {
  name?: string;
  description?: string | null;
  questions?: unknown;
  screens?: FormScreenInput[];
}

const WRITABLE_FORM_STATUSES = ["DRAFT", "PUBLISHED"];

async function mutateWritableForm<T>(
  tenantId: string,
  id: string,
  mutate: (where: Prisma.WhatsAppFormWhereUniqueInput) => Promise<T>,
): Promise<T> {
  try {
    return await mutate({ id, tenantId, metaFlowId: null, status: { in: WRITABLE_FORM_STATUSES } });
  } catch (error) {
    if (!error || typeof error !== "object" || !("code" in error) || error.code !== "P2025") throw error;
    const current = await findScoped(tenantId, id);
    if (current.status === "PUBLISHING") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This form is locked for publishing. Refresh for its latest status or duplicate it to make changes.");
    }
    if (current.metaFlowId) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This form is linked to Meta. Duplicate it to make changes.");
    }
    throw new ApiError(ErrorCodes.CONFLICT, 409, "This form changed. Refresh and try again.");
  }
}

export async function updateForm(
  tenantId: string,
  id: string,
  input: UpdateFormInput,
): Promise<FormPublic> {
  const data: Prisma.WhatsAppFormUpdateInput = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  let legacyQuestions: Prisma.InputJsonValue | undefined;
  if (input.questions !== undefined && input.screens === undefined) {
    const existing = await findScoped(tenantId, id);
    if (readFormScreens(existing.questions)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This form uses screens. Reopen it before editing its fields.");
    }
    legacyQuestions = existing.questions as Prisma.InputJsonValue;
  }
  if (input.questions !== undefined || input.screens !== undefined) {
    const questions = formContent(input);
    await validateContactMappings(tenantId, readFormQuestions(questions));
    data.questions = questions;
    // A locally published form can still be edited and saved as a draft.
    data.status = "DRAFT";
  }
  const row = await mutateWritableForm(tenantId, id, (where) => prisma.whatsAppForm.update({
    where: { ...where, ...(legacyQuestions === undefined ? {} : { questions: { equals: legacyQuestions } }) }, data,
  }));
  return toPublic(row);
}

export async function setFormStatus(
  tenantId: string,
  id: string,
  publish: boolean,
): Promise<FormPublic> {
  if (!publish) {
    const row = await mutateWritableForm(tenantId, id, (where) =>
      prisma.whatsAppForm.update({ where, data: { status: "DRAFT" } }),
    );
    return toPublic(row);
  }

  const existing = await findScoped(tenantId, id);
  if (existing.metaFlowId && existing.status === "PUBLISHED") return toPublic(existing);

  // Claim and snapshot the exact form before calling Meta. Every local
  // mutation uses the same guard, so edits cannot race the provider publish.
  const locked = await mutateWritableForm(tenantId, id, (where) =>
    prisma.whatsAppForm.update({
      where: { ...where, AND: { status: existing.status } },
      data: { status: "PUBLISHING" },
    }),
  );
  const claim = { id, tenantId, status: "PUBLISHING", metaFlowId: null, updatedAt: locked.updatedAt };
  const form = toPublic(locked);
  let sync: Awaited<ReturnType<typeof syncFormToMeta>>;
  try {
    const errs = validateForm(form.name, form.questions);
    if (form.screens) errs.push(...validateScreens(form.screens));
    const overfull = overfullScreen(buildFlowJson(form));
    if (overfull) errs.push(`"${overfull}" has too much on one screen for WhatsApp. Move some questions to another screen.`);
    if (errs.length > 0) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, errs.join(" "));
    }
    await validateContactMappings(tenantId, form.questions);
    sync = await syncFormToMeta(tenantId, form);
  } catch (error) {
    // Meta might have published this asset despite a lost acknowledgement.
    // Retain its ID for reconciliation and keep its question schema locked.
    const data = error instanceof MetaFormPublicationUnconfirmed
      ? { metaFlowId: error.flowId }
      : { status: existing.status };
    await prisma.whatsAppForm.updateMany({ where: claim, data });
    throw error;
  }

  // If this write fails after Meta accepted publication, the claim remains
  // locked so the form's original questions cannot be overwritten.
  const row = await prisma.whatsAppForm.update({
    where: claim,
    data: { status: "PUBLISHED", ...("metaFlowId" in sync ? { metaFlowId: sync.metaFlowId } : {}) },
  });
  return toPublic(row);
}

export async function deleteForm(tenantId: string, id: string): Promise<void> {
  await mutateWritableForm(tenantId, id, (where) => prisma.whatsAppForm.delete({ where }));
}
