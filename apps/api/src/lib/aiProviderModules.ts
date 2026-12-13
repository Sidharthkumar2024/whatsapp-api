import { AiProviderKey } from "@nexaflow/db";

export const CUSTOMER_AI_MODULES = ["AI_AGENTS", "VOICE_PREVIEW", "COPYWRITING", "ADS_OPTIMIZER"] as const;
export type CustomerAiModule = (typeof CUSTOMER_AI_MODULES)[number];

const voiceReasoningVendors = [AiProviderKey.OPENAI, AiProviderKey.ANTHROPIC, AiProviderKey.GEMINI] as const;
export type VoiceReasoningVendor = (typeof voiceReasoningVendors)[number];

export function voiceReasoningVendor(provider: AiProviderKey, baseUrl?: string | null): VoiceReasoningVendor | undefined {
  if (baseUrl?.trim()) return undefined;
  return voiceReasoningVendors.find((vendor) => vendor === provider);
}
