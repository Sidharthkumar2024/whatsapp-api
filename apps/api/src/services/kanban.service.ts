import { prisma } from "@nexaflow/db";

// =====================================================================
// Conversation Kanban — group active conversations into columns by label so
// agents can drag chats across label columns. Reuses the existing label model +
// the /conversations/:id/labels endpoints for moves. buildLabelBoard is pure +
// unit-tested.
// =====================================================================

export const UNLABELED_COLUMN = "__unlabeled__";

export interface BoardCard {
  id: string;
  contactName: string;
  agentName: string | null;
  lastMessageAt: string | null;
  labels: string[];
}
export interface BoardColumn {
  id: string; // label name, or UNLABELED_COLUMN
  name: string;
  color: string;
  conversations: BoardCard[];
}

interface LabelLike {
  name: string;
  color: string;
}
interface ConversationLike {
  id: string;
  labels: string[];
  lastMessageAt: Date | null;
  contact: { name: string | null; phoneNumber: string } | null;
  agent: { name: string | null } | null;
}

function toCard(c: ConversationLike): BoardCard {
  return {
    id: c.id,
    contactName: c.contact?.name || c.contact?.phoneNumber || "Unknown",
    agentName: c.agent?.name ?? null,
    lastMessageAt: c.lastMessageAt ? c.lastMessageAt.toISOString() : null,
    labels: c.labels ?? [],
  };
}

/**
 * Pure: lay conversations out into one column per label (plus a leading
 * "Unlabeled" intake column). A conversation appears in every column whose label
 * it carries; conversations with no known label land in Unlabeled.
 */
export function buildLabelBoard(labels: LabelLike[], conversations: ConversationLike[]): BoardColumn[] {
  const columns: BoardColumn[] = labels.map((l) => ({
    id: l.name,
    name: l.name,
    color: l.color,
    conversations: [],
  }));
  const byName = new Map(columns.map((c) => [c.id, c]));
  const unlabeled: BoardColumn = {
    id: UNLABELED_COLUMN,
    name: "Unlabeled",
    color: "#94a3b8",
    conversations: [],
  };

  for (const c of conversations) {
    const matched = (c.labels ?? []).filter((l) => byName.has(l));
    if (matched.length === 0) {
      unlabeled.conversations.push(toCard(c));
    } else {
      for (const l of matched) byName.get(l)!.conversations.push(toCard(c));
    }
  }
  return [unlabeled, ...columns];
}

export async function getBoard(tenantId: string): Promise<BoardColumn[]> {
  const [labels, conversations] = await Promise.all([
    prisma.label.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" } }),
    prisma.conversation.findMany({
      where: { tenantId, isActive: true },
      include: {
        contact: { select: { name: true, phoneNumber: true } },
        agent: { select: { name: true } },
      },
      orderBy: { lastMessageAt: "desc" },
      take: 500,
    }),
  ]);
  return buildLabelBoard(labels, conversations);
}
