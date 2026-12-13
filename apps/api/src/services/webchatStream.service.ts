import { createClient } from "redis";

// =====================================================================
// Web-chat live stream (T-042 follow-up). Pushes agent replies to the
// embedded widget instantly over Server-Sent Events instead of the 4s
// poll. SSE (native EventSource) needs no client library — right for an
// embeddable widget. Fan-out is backed by a dedicated Redis pub/sub
// channel per (tenant, session) so it stays correct across API replicas;
// if Redis is down, publish/subscribe fail quietly and the widget's poll
// fallback covers it.
// =====================================================================

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const STREAM_TIMEOUT_MS = 1500;

export interface WebchatStreamMessage {
  id: string;
  from: "visitor" | "business";
  text: string;
  mediaUrl?: string | null;
  at: string | Date;
  payload?: { type: "quick_replies"; choices: Array<{ id: string; title: string }> };
}

/** Redis channel for one visitor session. */
export function webchatChannel(tenantId: string, sessionId: string): string {
  return `nxwebchat:${tenantId}:${sessionId}`;
}

type Listener = (raw: string) => void;

let pub: ReturnType<typeof createClient> | null = null;
let sub: ReturnType<typeof createClient> | null = null;
let connecting: Promise<void> | null = null;
let generation = 0;
// One Redis subscription per channel; fan out to N local SSE listeners.
const listeners = new Map<string, Set<Listener>>();
const registrations = new Map<string, Promise<void>>();

async function bounded<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Website stream unavailable")), STREAM_TIMEOUT_MS);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}

function disconnect(client: ReturnType<typeof createClient> | null) {
  if (client?.isOpen) void client.disconnect().catch(() => undefined);
}

function invalidate() {
  generation += 1;
  const previous = [pub, sub];
  pub = null; sub = null; connecting = null;
  registrations.clear();
  for (const client of new Set(previous)) disconnect(client);
}

function fanOut(channel: string, raw: string) {
  for (const listener of listeners.get(channel) ?? []) listener(raw);
}

function register(client: ReturnType<typeof createClient>, channel: string) {
  const existing = registrations.get(channel);
  if (existing) return existing;
  const attempt = bounded(client.subscribe(channel, raw => fanOut(channel, raw))).catch(error => {
    if (sub === client) invalidate();
    throw error;
  });
  registrations.set(channel, attempt);
  return attempt;
}

async function ensureClients(): Promise<void> {
  if (connecting) return connecting;
  if (pub?.isReady && sub?.isReady) return;
  invalidate();
  const revision = generation;
  const nextPub = createClient({ url: REDIS_URL, disableOfflineQueue: true,
    socket: { connectTimeout: STREAM_TIMEOUT_MS, reconnectStrategy: false } });
  const nextSub = nextPub.duplicate();
  nextPub.on("error", () => undefined);
  nextSub.on("error", () => undefined);
  pub = nextPub; sub = nextSub;
  const attempt = (async () => {
    try {
      await bounded(Promise.all([nextPub.connect(), nextSub.connect()]));
      if (revision !== generation) throw new Error("Website stream stopped");
      // Preserve existing SSE listeners if a transient outage replaced Redis.
      await Promise.all([...listeners.keys()].map(channel => register(nextSub, channel)));
    } catch (error) {
      if (revision === generation) invalidate();
      disconnect(nextPub); disconnect(nextSub);
      throw error;
    }
  })();
  connecting = attempt;
  try { await attempt; } finally { if (connecting === attempt) connecting = null; }
}

/** Publish an outbound message to a visitor's live stream. No-throw. */
export async function publishWebchatMessage(
  tenantId: string,
  sessionId: string,
  message: WebchatStreamMessage,
): Promise<void> {
  let client: ReturnType<typeof createClient> | null = null;
  try {
    await ensureClients();
    client = pub;
    if (!client) return;
    await bounded(client.publish(
      webchatChannel(tenantId, sessionId),
      JSON.stringify({ ...message, at: new Date(message.at).toISOString() }),
    ));
  } catch {
    if (client && pub === client) invalidate();
    console.warn("[webchat-stream] live delivery unavailable; saved messages remain available to polling.");
  }
}

/** Publish a transient "business is typing" ping to a visitor's stream. */
export async function publishWebchatTyping(
  tenantId: string,
  sessionId: string,
): Promise<void> {
  let client: ReturnType<typeof createClient> | null = null;
  try {
    await ensureClients();
    client = pub;
    if (!client) return;
    await bounded(client.publish(
      webchatChannel(tenantId, sessionId),
      JSON.stringify({ type: "typing" }),
    ));
  } catch {
    if (client && pub === client) invalidate();
    /* Redis down — typing is best-effort, ignore. */
  }
}

/**
 * Subscribe an SSE connection to a session's stream. Returns an async
 * unsubscribe. One Redis subscription is shared across all local listeners
 * for the channel and released when the last one leaves.
 */
export async function subscribeWebchat(
  tenantId: string,
  sessionId: string,
  listener: Listener,
): Promise<() => Promise<void>> {
  await ensureClients();
  const client = sub;
  if (!client) throw new Error("Website stream unavailable");
  const channel = webchatChannel(tenantId, sessionId);
  let set = listeners.get(channel);
  if (!set) {
    set = new Set();
    listeners.set(channel, set);
  }
  set.add(listener);
  const subscribedSet = set;
  try {
    await register(client, channel);
    if (sub !== client) throw new Error("Website stream stopped");
  } catch (error) {
    subscribedSet.delete(listener);
    if (listeners.get(channel) === subscribedSet && subscribedSet.size === 0) listeners.delete(channel);
    throw error;
  }

  return async () => {
    const s = listeners.get(channel);
    if (!s || s !== subscribedSet) return;
    s.delete(listener);
    if (s.size === 0) {
      listeners.delete(channel);
      registrations.delete(channel);
      try {
        if (sub) await bounded(sub.unsubscribe(channel));
      } catch {
        /* connection may already be gone */
      }
    }
  };
}

/** Test/shutdown helper. */
export async function closeWebchatStream(): Promise<void> {
  listeners.clear();
  invalidate();
}
