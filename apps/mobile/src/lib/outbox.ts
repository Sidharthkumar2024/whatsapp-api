import AsyncStorage from "@react-native-async-storage/async-storage";

const OUTBOX_KEY = "nexaflow_mobile_outbox_v1";
const activeFlushes = new Map<string, Promise<{ sent: number; remaining: number }>>();

export interface QueuedTextMessage {
  id: string;
  tenantId: string;
  conversationId: string;
  body: string;
  replyToMessageId?: string;
  createdAt: string;
}

async function readAll(): Promise<QueuedTextMessage[]> {
  try {
    const value = await AsyncStorage.getItem(OUTBOX_KEY);
    if (!value) return [];
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is QueuedTextMessage => {
      if (!row || typeof row !== "object") return false;
      const item = row as Partial<QueuedTextMessage>;
      return Boolean(
        item.id && item.tenantId && item.conversationId && item.body && item.createdAt,
      );
    });
  } catch {
    return [];
  }
}

async function writeAll(items: QueuedTextMessage[]): Promise<void> {
  await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(items.slice(-100)));
}

export async function queueTextMessage(input: {
  tenantId: string;
  conversationId: string;
  body: string;
  replyToMessageId?: string;
}): Promise<QueuedTextMessage> {
  const item: QueuedTextMessage = {
    ...input,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    body: input.body.trim(),
    createdAt: new Date().toISOString(),
  };
  const current = await readAll();
  await writeAll([...current, item]);
  return item;
}

export async function listQueuedMessages(
  tenantId: string,
  conversationId?: string,
): Promise<QueuedTextMessage[]> {
  return (await readAll()).filter(
    (item) =>
      item.tenantId === tenantId &&
      (!conversationId || item.conversationId === conversationId),
  );
}

export async function flushQueuedMessages(args: {
  tenantId: string;
  send: (item: QueuedTextMessage) => Promise<void>;
}): Promise<{ sent: number; remaining: number }> {
  const existing = activeFlushes.get(args.tenantId);
  if (existing) return existing;

  const flush = (async () => {
    const all = await readAll();
    const keep: QueuedTextMessage[] = all.filter((item) => item.tenantId !== args.tenantId);
    let sent = 0;
    for (const item of all.filter((row) => row.tenantId === args.tenantId)) {
      try {
        await args.send(item);
        sent += 1;
      } catch {
        keep.push(item);
      }
    }
    await writeAll(keep);
    return {
      sent,
      remaining: keep.filter((item) => item.tenantId === args.tenantId).length,
    };
  })();

  activeFlushes.set(args.tenantId, flush);
  try {
    return await flush;
  } finally {
    if (activeFlushes.get(args.tenantId) === flush) activeFlushes.delete(args.tenantId);
  }
}
