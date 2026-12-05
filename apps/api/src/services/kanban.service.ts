import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { maskPhoneLabel } from "../middleware/privacy";

// =====================================================================
// Conversation Kanban — group active conversations into columns by label so
// agents can move chats across label columns without replacing unrelated tags.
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
  labelId: string | null;
  parentId: string | null;
  name: string;
  color: string;
  conversations: BoardCard[];
}

interface LabelLike {
  id?: string;
  name: string;
  color: string;
  parentId?: string | null;
}
interface ConversationLike {
  id: string;
  labels: string[];
  lastMessageAt: Date | null;
  contact: { name: string | null; phoneNumber: string } | null;
  agent: { name: string | null } | null;
}

function toCard(c: ConversationLike, maskPhone: boolean): BoardCard {
  const contactName = c.contact?.name || c.contact?.phoneNumber || "Unknown";
  return {
    id: c.id,
    contactName: maskPhone ? maskPhoneLabel(contactName) : contactName,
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
export function buildLabelBoard(labels: LabelLike[], conversations: ConversationLike[], maskPhone = false): BoardColumn[] {
  const columns: BoardColumn[] = labels.map((l) => ({
    id: l.name,
    labelId: l.id ?? null,
    parentId: l.parentId ?? null,
    name: l.name,
    color: l.color,
    conversations: [],
  }));
  const byName = new Map(columns.map((c) => [c.id, c]));
  const unlabeled: BoardColumn = {
    id: UNLABELED_COLUMN,
    labelId: null,
    parentId: null,
    name: "Unlabeled",
    color: "#94a3b8",
    conversations: [],
  };

  for (const c of conversations) {
    const matched = [...new Set(c.labels ?? [])].filter(label => byName.has(label));
    const card = toCard(c, maskPhone);
    if (matched.length === 0) {
      unlabeled.conversations.push(card);
    } else {
      for (const l of matched) byName.get(l)!.conversations.push(card);
    }
  }
  return [unlabeled, ...columns];
}

export async function getBoard(tenantId: string, scope: Prisma.ConversationWhereInput, maskPhone: boolean): Promise<BoardColumn[]> {
  const [labels, conversations] = await Promise.all([
    prisma.label.findMany({
      where: { tenantId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, color: true, parentId: true },
    }),
    prisma.conversation.findMany({
      where: { ...scope, tenantId, isActive: true },
      select: {
        id: true, labels: true, lastMessageAt: true,
        contact: { select: { name: true, phoneNumber: true } },
        agent: { select: { name: true } },
      },
      orderBy: { lastMessageAt: "desc" },
      take: 500,
    }),
  ]);
  return buildLabelBoard(labels, conversations, maskPhone);
}

export async function moveBoardConversation(args: {
  tenantId: string;
  id: string;
  scope: Prisma.ConversationWhereInput;
  fromLabelId: string | null;
  toLabelId: string | null;
}) {
  const { tenantId, id, scope, fromLabelId, toLabelId } = args;
  const where = { ...scope, id, tenantId, isActive: true } as const;
  try {
    return await prisma.$transaction(async (tx) => {
      const conversation = await tx.conversation.findFirst({ where, select: { labels: true } });
      if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Active conversation not found.");
      if (fromLabelId === toLabelId) return { labels: conversation.labels };
      const ids = [fromLabelId, toLabelId].filter((labelId): labelId is string => labelId !== null);
      const definitions = await tx.label.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, name: true } });
      if (definitions.length !== ids.length) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "A selected label is no longer available.");
      const source = definitions.find(label => label.id === fromLabelId)?.name;
      const destination = definitions.find(label => label.id === toLabelId)?.name;
      if (source && !conversation.labels.includes(source)) {
        if (!destination || conversation.labels.includes(destination)) return { labels: conversation.labels };
        throw new ApiError(ErrorCodes.CONFLICT, 409, "The conversation changed. Refresh the board and try again.");
      }
      const labels = conversation.labels.filter(name => name !== source);
      if (destination && !labels.includes(destination)) labels.push(destination);
      const updated = await tx.conversation.updateMany({ where, data: { labels } });
      if (updated.count !== 1) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Active conversation not found.");
      return { labels };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The conversation changed. Refresh the board and try again.");
    }
    throw error;
  }
}
