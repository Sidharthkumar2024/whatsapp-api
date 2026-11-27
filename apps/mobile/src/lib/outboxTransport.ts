import { api, ApiClientError } from "./api";
import { OutboxNotSentError, type OutboxAccount, type QueuedTextMessage } from "./outbox";
import { useAuth } from "../store/auth";

export function isOutboxAccountCurrent(account: OutboxAccount): boolean {
  const { user, hydrating, signingIn } = useAuth.getState();
  return !hydrating && !signingIn && user?.id === account.userId && user.tenantId === account.tenantId;
}
export async function sendOutboxText(item: QueuedTextMessage): Promise<void> {
  const current = () => Boolean(item.userId && isOutboxAccountCurrent({ tenantId: item.tenantId, userId: item.userId }));
  if (!current()) throw new OutboxNotSentError("Account changed before submission. This draft has not been sent.");
  try {
    const message = await api.postOnce<{ id?: unknown }>(`/api/v1/conversations/${encodeURIComponent(item.conversationId)}/messages`, {
      body: item.body,
      ...(item.replyToMessageId ? { replyToMessageId: item.replyToMessageId } : {}),
      ...(item.includeSignature === true ? { includeSignature: true } : {}),
    }, current);
    if (!message || typeof message.id !== "string" || !message.id.trim()) throw new Error("The server did not confirm a message reference. Check the conversation before retrying.");
  } catch (error) {
    if (error instanceof ApiClientError && error.code === "ACCOUNT_CHANGED") throw new OutboxNotSentError(error.message);
    throw error;
  }
}
