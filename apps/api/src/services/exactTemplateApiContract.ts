import { createHash } from "node:crypto";
import { z } from "zod";

export const EXACT_TEMPLATE_CONTRACT = "NEXADLY_EXACT_TEMPLATE_V1";
export const EXACT_EVENT_CONTRACT = "NEXADLY_NUMBER_EVENT_V1";
export const EXACT_TEMPLATE_ORIGIN = "https://api.nexadly.com";
const identifier = z.string().min(1).max(191).regex(/^[A-Za-z0-9_-]+$/u);
export const exactTemplateSelectionSchema = z.object({
  wabaNumberId: identifier,
  language: z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/u),
}).strict();
export const exactTemplateSendSchema = exactTemplateSelectionSchema.extend({
  templateId: identifier,
  expectedRevision: z.string().min(1).max(191),
  expectedContentSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  clientEventId: z.string().regex(/^[A-Za-z0-9_.:-]{1,191}$/u),
  expiresAt: z.string().datetime(),
  phoneNumber: z.string().regex(/^\+[1-9][0-9]{7,14}$/u),
  bodyParams: z.array(z.string().min(1).max(1000).refine(value => Boolean(value.trim()) && !/[\p{Cc}\p{Cf}]/u.test(value))).max(20),
}).strict();
export type ExactTemplateSendInput = z.infer<typeof exactTemplateSendSchema>;
export interface ExactTemplateProof {
  contract: typeof EXACT_TEMPLATE_CONTRACT;
  origin: typeof EXACT_TEMPLATE_ORIGIN;
  providerTenantId: string;
  apiKeyId: string;
  numberId: string;
  templateId: string;
  metaTemplateId: string;
  revision: string;
  status: "APPROVED";
  category: "UTILITY" | "MARKETING";
  name: string;
  language: string;
  headerFormat: "NONE";
  body: string;
  footer: "";
  buttons: [];
  contentSha256: string;
  observedAt: string;
}
export const exactHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
/** This tuple is shared with the already implemented Chair Manage client. */
export function exactTemplateContentHash(proof: Omit<ExactTemplateProof, "contentSha256" | "observedAt">) {
  return exactHash([
    proof.contract, proof.origin, proof.providerTenantId, proof.apiKeyId, proof.numberId,
    proof.templateId, proof.metaTemplateId, proof.revision, proof.status, proof.category,
    proof.name, proof.language, proof.headerFormat, proof.body, proof.footer, proof.buttons,
  ]);
}
export function exactBodyPositions(body: string): number[] | null {
  const expression = /\{\{\s*([1-9]\d*)\s*\}\}/gu;
  const positions = [...new Set([...body.matchAll(expression)].map(match => Number(match[1])))].sort((a, b) => a - b);
  return positions.length <= 20 && positions.every((value, index) => value === index + 1) &&
    !/\{\{|\}\}/u.test(body.replace(expression, "")) ? positions : null;
}
