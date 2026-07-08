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

export interface WebchatStreamMessage {
  id: string;
  from: "visitor" | "business";
  text: string;
  mediaUrl?: string | null;
  at: string | Date;
}

/** Redis channel for one visitor session. */
export function webchatChannel(tenantId: string, sessionId: string): string {
  return `nxwebchat:${tenantId}:${sessionId}`;
}

type Listener = (raw: string) => void;

let pub: ReturnType<typeof createClient> | null = null;
let sub: ReturnType<typeof createClient> | null = null;
// One Redis subscription per channel; fan out to N local SSE listeners.
const listeners = new Map<string, Set<Listener>>();

async function ensureClients(): Promise<void> {
  if (!pub) {
    pub = createClient({ url: REDIS_URL });
    pub.on("error", (e) => console.error("[webchat-stream:pub]", (e as Error).message));
    await pub.connect();
  }
  if (!sub) {
    sub = pub.duplicate();
    sub.on("error", (e) => console.error("[webchat-stream:sub]", (e as Error).message));
    await sub.connect();
  }
}

/** Publish an outbound message to a visitor's live stream. No-throw. */
export async function publishWebchatMessage(
  tenantId: string,
  sessionId: string,
  message: WebchatStreamMessage,
): Promise<void> {
  try {
    await ensureClients();
    await pub!.publish(
      webchatChannel(tenantId, sessionId),
      JSON.stringify({ ...message, at: new Date(message.at).toISOString() }),
    );
  } catch (err) {
    console.error("[webchat-stream] publish failed:", (err as Error).message);
  }
}

/** Publish a transient "business is typing" ping to a visitor's stream. */
export async function publishWebchatTyping(
  tenantId: string,
  sessionId: string,
): Promise<void> {
  try {
    await ensureClients();
    await pub!.publish(
      webchatChannel(tenantId, sessionId),
      JSON.stringify({ type: "typing" }),
    );
  } catch {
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
  const channel = webchatChannel(tenantId, sessionId);
  let set = listeners.get(channel);
  if (!set) {
    set = new Set();
    listeners.set(channel, set);
    await sub!.subscribe(channel, (raw) => {
      const s = listeners.get(channel);
      if (s) for (const l of s) l(raw);
    });
  }
  set.add(listener);

  return async () => {
    const s = listeners.get(channel);
    if (!s) return;
    s.delete(listener);
    if (s.size === 0) {
      listeners.delete(channel);
      try {
        await sub!.unsubscribe(channel);
      } catch {
        /* connection may already be gone */
      }
    }
  };
}

/** Test/shutdown helper. */
export async function closeWebchatStream(): Promise<void> {
  listeners.clear();
  await Promise.allSettled([pub?.quit(), sub?.quit()]);
  pub = null;
  sub = null;
}
