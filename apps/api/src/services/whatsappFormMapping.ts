import { ApiError } from "@nexaflow/shared";
import { normalizeDefaultValue, type AttributeType } from "./customAttribute.service";
import type { FormQuestion, FormQuestionType } from "./whatsappForm.service";

const TARGET_TYPES: Partial<Record<FormQuestionType, AttributeType[]>> = {
  SHORT_ANSWER: ["TEXT", "LINK"],
  PARAGRAPH: ["TEXT"],
  EMAIL: ["TEXT"],
  PHONE: ["TEXT"],
  NUMBER: ["NUMBER"],
  DATE: ["DATE"],
  MULTIPLE_CHOICE: ["TEXT", "LIST", "CHECKBOX"],
  DROPDOWN: ["TEXT", "LIST", "CHECKBOX"],
};

export function supportsContactMapping(question: FormQuestion, type: string) {
  if (type === "CHECKBOX" && !["true", "false"].every((value) =>
    question.options?.some((option) => option.toLowerCase() === value),
  )) return false;
  return TARGET_TYPES[question.type]?.includes(type as AttributeType) ?? false;
}

export function mappedContactValue(
  question: FormQuestion,
  target: { type: string; options: string[] },
  raw: unknown,
) {
  if (!supportsContactMapping(question, target.type)) return null;

  let value = raw;
  if (question.type === "MULTIPLE_CHOICE" || question.type === "DROPDOWN") {
    if (typeof raw !== "string" || !/^(0|[1-9]\d*)$/.test(raw)) return null;
    value = question.options?.[Number(raw)];
  }
  if (target.type === "NUMBER" && typeof value === "string") {
    const numberText = value.trim();
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(numberText)) return null;
    value = numberText;
  }
  if (typeof value !== "string" && (target.type !== "NUMBER" || typeof value !== "number")) return null;
  if (target.type === "CHECKBOX" && typeof value === "string") value = value.toLowerCase();

  try {
    return normalizeDefaultValue(target.type as AttributeType, value, target.options);
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}
