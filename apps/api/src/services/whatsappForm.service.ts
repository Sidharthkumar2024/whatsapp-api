import crypto from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { syncFormToMeta } from "./whatsappFlowsApi.service";

// =====================================================================
// WhatsApp Forms (Google-Form-style builder → Meta WhatsApp Flows). A form is
// an ordered list of questions. Drafts can be incomplete; publishing requires a
// valid form (validateForm). Mapping to Flow JSON + the Meta Flows API is a
// later slice. normalizeQuestions / validateForm are pure + unit-tested.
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

export interface FormQuestion {
  id: string;
  type: FormQuestionType;
  label: string;
  required: boolean;
  placeholder?: string;
  options?: string[];
}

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
    out.push(q);
    if (out.length >= MAX_QUESTIONS) break;
  }
  return out;
}

/** Pure: strict validation for publishing. Returns violations ([] = valid). */
export function validateForm(name: string, questions: FormQuestion[]): string[] {
  const errs: string[] = [];
  if (!name?.trim()) errs.push("Form name is required.");
  if (questions.length === 0) errs.push("Add at least one question.");
  questions.forEach((q, i) => {
    if (!q.label?.trim()) errs.push(`Question ${i + 1} needs a label.`);
    if (CHOICE_TYPES.includes(q.type) && (q.options?.length ?? 0) < 2) {
      errs.push(`Question ${i + 1} ("${q.label || q.type}") needs at least 2 options.`);
    }
  });
  return errs;
}

export interface FormPublic {
  id: string;
  name: string;
  description: string | null;
  status: string;
  questions: FormQuestion[];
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
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    questions: normalizeQuestions(row.questions),
    metaFlowId: row.metaFlowId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface FormInput {
  name: string;
  description?: string | null;
  questions?: unknown;
}

export async function createForm(tenantId: string, input: FormInput): Promise<FormPublic> {
  const row = await prisma.whatsAppForm.create({
    data: {
      tenantId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      questions: normalizeQuestions(input.questions) as unknown as Prisma.InputJsonValue,
    },
  });
  return toPublic(row);
}

export async function listForms(tenantId: string): Promise<FormPublic[]> {
  const rows = await prisma.whatsAppForm.findMany({ where: { tenantId }, orderBy: { updatedAt: "desc" } });
  return rows.map(toPublic);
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
}

export async function updateForm(
  tenantId: string,
  id: string,
  input: UpdateFormInput,
): Promise<FormPublic> {
  await findScoped(tenantId, id);
  const data: Prisma.WhatsAppFormUpdateInput = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.questions !== undefined) {
    data.questions = normalizeQuestions(input.questions) as unknown as Prisma.InputJsonValue;
    // Editing content returns a published form to draft (Meta requires re-publish).
    data.status = "DRAFT";
  }
  const row = await prisma.whatsAppForm.update({ where: { id }, data });
  return toPublic(row);
}

export async function setFormStatus(
  tenantId: string,
  id: string,
  publish: boolean,
): Promise<FormPublic> {
  const existing = await findScoped(tenantId, id);
  const data: Prisma.WhatsAppFormUpdateInput = { status: publish ? "PUBLISHED" : "DRAFT" };

  if (publish) {
    const errs = validateForm(existing.name, normalizeQuestions(existing.questions));
    if (errs.length > 0) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, errs.join(" "));
    }
    // Push to the Meta Flows API when WABA is configured; otherwise publish
    // locally (a real Meta sync happens once credentials are set). A genuine
    // Meta rejection throws and aborts the publish.
    const sync = await syncFormToMeta(tenantId, toPublic(existing), existing.metaFlowId);
    if ("metaFlowId" in sync) data.metaFlowId = sync.metaFlowId;
  }

  const row = await prisma.whatsAppForm.update({ where: { id }, data });
  return toPublic(row);
}

export async function deleteForm(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.whatsAppForm.delete({ where: { id } });
}
