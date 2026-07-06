// ============================================================================
// Broadcast retargeting (Phase 2a — AiSensy "Retarget" parity).
//
// A finished broadcast leaves per-recipient delivery state on the
// campaign's outbound Message rows (status / deliveredAt / readAt) and
// reply signals on the same conversations' inbound rows. Retargeting
// segments those recipients by engagement state and mints a NEW draft
// campaign whose audience is the matching contact ids — the existing
// dispatch pipeline (throttle, wallet debit, compliance, opt-out
// filtering) then treats it like any other campaign.
//
// States mirror what operators actually re-broadcast on:
//   delivered    — WhatsApp confirmed delivery (incl. read)
//   read         — recipient opened it
//   not_read     — delivered but never read (nudge candidates)
//   replied      — sent an inbound message after the campaign started
//   not_replied  — delivered but never replied (follow-up candidates)
//   failed       — send failed (retry after fixing numbers)
// ============================================================================

import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, MessageDirection, MessageStatus } from "@nexaflow/shared";

export const RETARGET_STATES = [
  "delivered",
  "read",
  "not_read",
  "replied",
  "not_replied",
  "failed",
] as const;
export type RetargetState = (typeof RETARGET_STATES)[number];

export interface RetargetAudience {
  /** Unique contact ids across every requested state. */
  contactIds: string[];
  /** Per-state unique contact counts (a contact can appear in several). */
  counts: Record<RetargetState, number>;
  /** Total outbound recipients the source campaign reached. */
  sourceRecipients: number;
}

/**
 * Resolve the retarget audience for a campaign. Read-only.
 * Tenant-scoped: throws 404 when the campaign isn't the tenant's.
 */
export async function resolveRetargetAudience(args: {
  tenantId: string;
  campaignId: string;
  states: RetargetState[];
}): Promise<RetargetAudience> {
  const campaign = await prisma.campaign.findFirst({
    where: { id: args.campaignId, tenantId: args.tenantId },
    select: { id: true, startedAt: true, createdAt: true },
  });
  if (!campaign) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Campaign not found.");
  }

  // One pass over the campaign's outbound messages, joined to the
  // conversation for the contact id. A campaign sends one message per
  // recipient, so this is recipient-cardinality, not message-history.
  const outbound = await prisma.message.findMany({
    where: {
      campaignId: campaign.id,
      direction: MessageDirection.OUTBOUND,
      conversation: { tenantId: args.tenantId },
    },
    select: {
      status: true,
      deliveredAt: true,
      readAt: true,
      conversationId: true,
      conversation: { select: { contactId: true } },
    },
  });

  const byState: Record<RetargetState, Set<string>> = {
    delivered: new Set(),
    read: new Set(),
    not_read: new Set(),
    replied: new Set(),
    not_replied: new Set(),
    failed: new Set(),
  };
  const conversationToContact = new Map<string, string>();
  const allRecipients = new Set<string>();

  for (const m of outbound) {
    const contactId = m.conversation?.contactId;
    if (!contactId) continue;
    allRecipients.add(contactId);
    conversationToContact.set(m.conversationId, contactId);

    const wasRead = m.status === MessageStatus.READ || m.readAt !== null;
    const wasDelivered =
      wasRead ||
      m.status === MessageStatus.DELIVERED ||
      m.deliveredAt !== null;

    if (m.status === MessageStatus.FAILED) byState.failed.add(contactId);
    if (wasDelivered) byState.delivered.add(contactId);
    if (wasRead) byState.read.add(contactId);
    if (wasDelivered && !wasRead) byState.not_read.add(contactId);
  }

  // Replies: any inbound message on those conversations after the
  // campaign went out. Only queried when a reply-dependent state was
  // requested, to keep the cheap states cheap.
  const needsReplies =
    args.states.includes("replied") || args.states.includes("not_replied");
  if (needsReplies && conversationToContact.size > 0) {
    const since = campaign.startedAt ?? campaign.createdAt;
    const inbound = await prisma.message.findMany({
      where: {
        conversationId: { in: [...conversationToContact.keys()] },
        direction: MessageDirection.INBOUND,
        createdAt: { gt: since },
      },
      select: { conversationId: true },
      distinct: ["conversationId"],
    });
    for (const m of inbound) {
      const contactId = conversationToContact.get(m.conversationId);
      if (contactId) byState.replied.add(contactId);
    }
    for (const contactId of byState.delivered) {
      if (!byState.replied.has(contactId)) byState.not_replied.add(contactId);
    }
  }

  const selected = new Set<string>();
  for (const state of args.states) {
    for (const id of byState[state]) selected.add(id);
  }

  return {
    contactIds: [...selected],
    counts: Object.fromEntries(
      RETARGET_STATES.map((s) => [s, byState[s].size]),
    ) as Record<RetargetState, number>,
    sourceRecipients: allRecipients.size,
  };
}
