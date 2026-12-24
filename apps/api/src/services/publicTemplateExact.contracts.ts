import { createHash } from "node:crypto";
import { z } from "zod";
export const EXACT_TEMPLATE_CONTRACT = "NEXADLY_EXACT_TEMPLATE_V1";
export const EXACT_TEMPLATE_ORIGIN = "https://api.nexadly.com";
const id = z.string().min(1).max(191).regex(/^[A-Za-z0-9_-]+$/);
export const exactTemplateSelection = z.object({ wabaNumberId: id, language: z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/) }).strict();
export const exactTemplateSendInput = z.object({
  wabaNumberId: id, templateId: id, language: z.string().regex(/^[a-z]{2,3}(?:_[A-Z]{2})?$/),
  expectedRevision: z.string().regex(/^[a-f0-9]{64}$/), expectedContentSha256: z.string().regex(/^[a-f0-9]{64}$/),
  clientEventId: z.string().min(1).max(191).regex(/^[A-Za-z0-9_.:-]+$/),
  expiresAt: z.string().datetime(),
  phoneNumber: z.string().regex(/^\+[1-9]\d{7,14}$/),
  bodyParams: z.array(z.string().min(1).max(1000).refine(value => value.trim().length > 0 && !/[\p{Cc}\p{Cf}]/u.test(value))).max(20),
}).strict();
export type ExactTemplateSendInput = z.output<typeof exactTemplateSendInput>;
export type ExactTemplateEvidence = {
  contract: typeof EXACT_TEMPLATE_CONTRACT; origin: typeof EXACT_TEMPLATE_ORIGIN;
  providerTenantId: string; apiKeyId: string; numberId: string; templateId: string; metaTemplateId: string;
  revision: string; status: "APPROVED"; category: "UTILITY" | "MARKETING"; name: string; language: string;
  headerFormat: "NONE"; body: string; footer: ""; buttons: []; contentSha256: string; observedAt: string;
};
export const exactHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function exactTemplateContentHash(evidence: Omit<ExactTemplateEvidence, "contentSha256" | "observedAt">) {
  return exactHash([evidence.contract, evidence.origin, evidence.providerTenantId, evidence.apiKeyId,
    evidence.numberId, evidence.templateId, evidence.metaTemplateId, evidence.revision, evidence.status,
    evidence.category, evidence.name, evidence.language, evidence.headerFormat, evidence.body, evidence.footer, evidence.buttons]);
}
