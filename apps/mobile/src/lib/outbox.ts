import AsyncStorage from "@react-native-async-storage/async-storage";

const OUTBOX_KEY = "nexaflow_mobile_outbox_v1";
export const OUTBOX_CAPACITY = 100;
export interface OutboxAccount { tenantId: string; userId: string }
export interface QueuedTextMessage {
  id: string;
  tenantId: string;
  // Legacy drafts without an owner are retained but never adopted or sent.
  userId?: string;
  conversationId: string;
  body: string;
  replyToMessageId?: string;
  includeSignature?: boolean;
  createdAt: string;
  state?: "queued" | "sending" | "held";
  lastError?: string;
}
export class OutboxError extends Error {}
export class OutboxNotSentError extends OutboxError {}
const activeFlushes = new Map<string, Promise<{ sent: number; remaining: number }>>();
const inFlight = new Set<string>();
const listeners = new Set<() => void>();
let storageTail: Promise<unknown> = Promise.resolve();
const belongsTo = (item: QueuedTextMessage, account: OutboxAccount) => item.tenantId === account.tenantId && item.userId === account.userId;
const accountKey = (account: OutboxAccount) => JSON.stringify([account.tenantId, account.userId]);

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = storageTail.then(operation, operation);
  storageTail = next.catch(() => undefined);
  return next;
}
async function readAll(): Promise<QueuedTextMessage[]> {
  const value = await AsyncStorage.getItem(OUTBOX_KEY);
  if (!value) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(value); } catch { throw new OutboxError("The saved outbox could not be read. Existing drafts have not been changed."); }
  if (!Array.isArray(parsed) || parsed.some(row => !row || typeof row !== "object" ||
    ["id", "tenantId", "conversationId", "body", "createdAt"].some(key => typeof row[key] !== "string" || !row[key]) ||
    (row.userId !== undefined && typeof row.userId !== "string"))) {
    throw new OutboxError("The saved outbox needs recovery. Existing drafts have not been changed.");
  }
  return (parsed as QueuedTextMessage[]).map(item => {
    if (!item.userId || (item.state === "sending" && !inFlight.has(item.id))) return {
      ...item, state: "held", lastError: "An earlier send was not confirmed. Check this conversation before retrying.",
    };
    return { ...item, state: ["queued", "sending", "held"].includes(item.state ?? "") ? item.state : "held" };
  });
}
async function writeAll(items: QueuedTextMessage[]): Promise<void> {
  await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  for (const listener of listeners) listener();
}
export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function queueTextMessage(input: OutboxAccount & {
  conversationId: string; body: string; replyToMessageId?: string; includeSignature?: boolean;
}): Promise<QueuedTextMessage> {
  return serialized(async () => {
    if (!input.userId || !input.tenantId || !input.conversationId || !input.body.trim() || input.body.trim().length > 4096) {
      throw new OutboxError("A signed-in account, conversation and text of up to 4096 characters are required.");
    }
    const current = await readAll();
    if (current.filter(item => belongsTo(item, input)).length >= OUTBOX_CAPACITY) {
      throw new OutboxError("Your outbox is full (100 messages). Review or cancel existing drafts first. Your new text has not been queued or sent.");
    }
    const item: QueuedTextMessage = { ...input, id: `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`,
      body: input.body.trim(), createdAt: new Date().toISOString(), state: "queued" };
    await writeAll([...current, item]);
    return item;
  });
}
export function listQueuedMessages(account: OutboxAccount, conversationId?: string): Promise<QueuedTextMessage[]> {
  return serialized(async () => (await readAll()).filter(item => belongsTo(item, account) && (!conversationId || item.conversationId === conversationId)));
}
export function cancelQueuedMessage(account: OutboxAccount, conversationId: string, id: string): Promise<void> {
  return serialized(async () => {
    const all = await readAll();
    const item = all.find(row => belongsTo(row, account) && row.conversationId === conversationId && row.id === id);
    if (!item) throw new OutboxError("This draft is not available in the selected account and conversation.");
    if (inFlight.has(id)) throw new OutboxError("This message is being submitted. Wait for the result before reviewing it.");
    await writeAll(all.filter(row => row !== item));
  });
}
interface SendArgs extends OutboxAccount {
  isCurrent: () => boolean;
  send: (item: QueuedTextMessage) => Promise<void>;
}
async function attempt(args: SendArgs, id: string, explicitRetry = false): Promise<boolean> {
  const item = await serialized(async () => {
    const all = await readAll();
    const row = all.find(value => value.id === id && belongsTo(value, args));
    if (!row || inFlight.has(id) || !args.isCurrent() || (!explicitRetry && row.state !== "queued")) return null;
    inFlight.add(id);
    try { await writeAll(all.map(value => value === row ? { ...row, state: "sending", lastError: undefined } : value)); }
    catch (error) { inFlight.delete(id); throw error; }
    return row;
  });
  if (!item) return false;
  try {
    if (!args.isCurrent()) throw new OutboxNotSentError("Account changed before submission. This draft has not been sent.");
    await args.send(item);
    await serialized(async () => { await writeAll((await readAll()).filter(row => !(row.id === id && belongsTo(row, args)))); });
    return true;
  } catch (error) {
    await serialized(async () => {
      const all = await readAll();
      await writeAll(all.map(row => row.id === id && belongsTo(row, args) ? {
        ...row, state: error instanceof OutboxNotSentError ? "queued" : "held",
        lastError: error instanceof Error ? error.message.slice(0, 500) : "Send not confirmed. Check this conversation before retrying.",
      } : row));
    });
    return false;
  } finally { inFlight.delete(id); }
}
export async function retryQueuedMessage(args: SendArgs & { conversationId: string; id: string; reviewed: true }): Promise<boolean> {
  // Only the explicit, conversation-scoped review UI calls this operation.
  const item = (await listQueuedMessages(args, args.conversationId)).find(row => row.id === args.id);
  if (!item || args.reviewed !== true) throw new OutboxError("Review this conversation before retrying its draft.");
  return attempt(args, item.id, true);
}
export async function flushQueuedMessages(args: SendArgs): Promise<{ sent: number; remaining: number }> {
  const key = accountKey(args);
  const existing = activeFlushes.get(key);
  if (existing) return existing;
  const flush = (async () => {
    const attempted = new Set<string>();
    const blocked = new Set<string>();
    let sent = 0;
    while (args.isCurrent()) {
      const items = await listQueuedMessages(args);
      for (const item of items) if (item.state !== "queued") blocked.add(item.conversationId);
      const next = items.find(item => item.state === "queued" && !attempted.has(item.id) && !blocked.has(item.conversationId));
      if (!next) break;
      attempted.add(next.id);
      if (await attempt(args, next.id)) sent += 1;
      else blocked.add(next.conversationId);
    }
    return { sent, remaining: (await listQueuedMessages(args)).length };
  })();
  activeFlushes.set(key, flush);
  try { return await flush; }
  finally { if (activeFlushes.get(key) === flush) activeFlushes.delete(key); }
}
