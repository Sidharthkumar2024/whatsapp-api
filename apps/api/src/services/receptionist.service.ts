// ============================================================================
// AI Receptionist (Phase B — the unique "AI employee" differentiator).
//
// This is an ORCHESTRATION layer, not new business logic: it composes
// capabilities the tenant already has into one product with one switch:
//   - autoReply      → Tenant.aiAgentAutoReply (default AI agent answers
//                      inbound WhatsApp)
//   - booking        → the agent may book appointments (ADR-143)
//   - greeting       → opens the first reply of a new chat
//   - reviewRequest  → post-visit WhatsApp Google-review request
//                      (delivered by the review-campaign worker)
//
// Turning the receptionist ON flips aiAgentAutoReply so the existing
// inbound path starts answering immediately; the rest are read by their
// respective features. Turning it OFF restores the previous state.
// ============================================================================

import { prisma } from "@nexaflow/db";

export interface ReceptionistConfig {
  enabled: boolean;
  autoReply: boolean;
  booking: boolean;
  payments: boolean;
  reviewRequest: boolean;
  /** Hours after a visit before the review request goes out. */
  reviewDelayHours: number;
  /** The Google review link inserted into the review-request message. */
  reviewLink: string | null;
  /** Optional greeting the agent opens with. */
  greeting: string | null;
}

export const DEFAULT_RECEPTIONIST: ReceptionistConfig = {
  enabled: false,
  autoReply: true,
  booking: true,
  payments: true,
  reviewRequest: true,
  reviewDelayHours: 3,
  reviewLink: null,
  greeting: null,
};

/** Coerce stored JSON (possibly partial/legacy) into a full config. */
export function normalizeReceptionist(raw: unknown): ReceptionistConfig {
  const r = (raw ?? {}) as Partial<ReceptionistConfig>;
  return {
    enabled: Boolean(r.enabled),
    autoReply: r.autoReply ?? DEFAULT_RECEPTIONIST.autoReply,
    booking: r.booking ?? DEFAULT_RECEPTIONIST.booking,
    payments: r.payments ?? DEFAULT_RECEPTIONIST.payments,
    reviewRequest: r.reviewRequest ?? DEFAULT_RECEPTIONIST.reviewRequest,
    reviewDelayHours:
      typeof r.reviewDelayHours === "number" &&
      r.reviewDelayHours >= 0 &&
      r.reviewDelayHours <= 168
        ? r.reviewDelayHours
        : DEFAULT_RECEPTIONIST.reviewDelayHours,
    reviewLink:
      typeof r.reviewLink === "string" && r.reviewLink.trim()
        ? r.reviewLink.trim()
        : null,
    greeting:
      typeof r.greeting === "string" && r.greeting.trim()
        ? r.greeting.trim().slice(0, 500)
        : null,
  };
}

export async function getReceptionistConfig(
  tenantId: string,
): Promise<ReceptionistConfig & { hasDefaultAgent: boolean }> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { receptionistConfig: true, aiAgentAutoReply: true },
  });
  const config = normalizeReceptionist(tenant?.receptionistConfig);
  // Reflect the live auto-reply switch so the UI never drifts from the
  // actual inbound behaviour.
  if (config.enabled) config.autoReply = tenant?.aiAgentAutoReply ?? config.autoReply;

  const defaultAgent = await prisma.aiAgent.findFirst({
    where: { tenantId, isDefault: true, status: "ACTIVE" },
    select: { id: true },
  });

  return { ...config, hasDefaultAgent: Boolean(defaultAgent) };
}

/**
 * Persist the receptionist config. When enabled, its autoReply flag is
 * mirrored onto Tenant.aiAgentAutoReply so the existing inbound handler
 * begins answering; when disabled, auto-reply is turned off too.
 */
export async function saveReceptionistConfig(
  tenantId: string,
  input: Partial<ReceptionistConfig>,
): Promise<ReceptionistConfig> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { receptionistConfig: true, aiAgentAutoReply: true },
  });
  const current = normalizeReceptionist(tenant?.receptionistConfig);
  // AI Agents has its own auto-reply switch; keep what is live now.
  if (current.enabled) current.autoReply = tenant?.aiAgentAutoReply ?? current.autoReply;
  const next = normalizeReceptionist({ ...current, ...input });

  // The receptionist's master switch drives the live auto-reply flag:
  // ON + autoReply enabled → answer inbound; OFF → stop answering.
  // Saving a greeting or review link must not touch it.
  const changesAutoReply = input.enabled !== undefined || (input.autoReply !== undefined && next.enabled);

  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      receptionistConfig: next as unknown as object,
      ...(changesAutoReply && { aiAgentAutoReply: next.enabled && next.autoReply }),
    },
  });

  return next;
}
