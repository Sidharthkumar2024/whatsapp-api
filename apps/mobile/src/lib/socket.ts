// Socket.io client singleton. Mirrors the server contract in
// apps/api/src/lib/realtime.ts:
//   - Connects to <API_BASE>/realtime with the JWT access token in the
//     `auth` payload (the server's middleware reads `socket.handshake.auth.token`).
//   - Conversation events are sent to authorized user rooms by the server.
//
// We lazily connect on first `useRealtime()` call so unauthenticated
// surfaces (login) never establish a socket.

import { io, Socket } from "socket.io-client";
import { API_BASE, NATIVE_PARTNER_ORIGIN_HEADERS, authSession, refreshAccessToken, tokenStore } from "./api";
import { isSocketAuthFailure } from "./socketAuth";

export type RealtimeEvent =
  | "message:received"
  | "message:sent"
  | "message:status"
  | "conversation:assigned"
  | "conversation:updated"
  | "lead:created"
  | "appointment:booked";

let socket: Socket | null = null;
let connectingPromise: Promise<Socket | null> | null = null;
let socketGeneration = 0;
let connectedAuthGeneration = -1, connectingAuthGeneration = -1;

async function connect(): Promise<Socket | null> {
  // A Socket owns its pending handshake/reconnect too. Recreating it while
  // connected=false can orphan the first connection outside logout cleanup.
  if (socket && connectedAuthGeneration === authSession.generation()) return socket;
  if (socket && connectedAuthGeneration !== authSession.generation()) disconnectSocket();
  if (connectingPromise && connectingAuthGeneration === authSession.generation()) return connectingPromise;

  const attempt = socketGeneration, generation = authSession.generation();
  const current = () => attempt === socketGeneration && generation === authSession.generation();
  const promise = (async () => {
    const token = await tokenStore.getAccess();
    if (!token || !current()) {
      return null;
    }
    const s = io(API_BASE, {
      path: "/realtime",
      transports: ["websocket"],
      extraHeaders: NATIVE_PARTNER_ORIGIN_HEADERS,
      auth: { token },
      reconnection: true,
      reconnectionAttempts: Infinity,
      // RN doesn't ship cookies; auth lives entirely in the `auth` payload.
      withCredentials: false,
    });

    let authRefreshAttempted = false;
    s.on("connect", () => {
      authRefreshAttempted = false;
    });
    s.on("connect_error", (err) => {
      if (!current() || socket !== s) return;
      // Don't log the token; just the reason.
      console.warn("[socket] connect_error:", err.message);
      if (!isSocketAuthFailure(err.message) || authRefreshAttempted) return;
      authRefreshAttempted = true;
      void refreshAccessToken().then((next) => {
        if (!next || !current() || socket !== s) {
          s.disconnect();
          return;
        }
        s.auth = { token: next.accessToken };
        // `connect` is safe while the manager is already retrying; the updated
        // auth payload is used on the next handshake either way.
        s.connect();
      });
    });

    socket = s; connectedAuthGeneration = generation;
    return s;
  })().catch(() => null);
  connectingPromise = promise;
  connectingAuthGeneration = generation;
  void promise.finally(() => { if (connectingPromise === promise) connectingPromise = null; });
  return promise;
}

/**
 * Subscribe to a server event for the lifetime of the React effect. Returns
 * a cleanup function suitable for useEffect.
 */
export function subscribe<T = unknown>(
  event: RealtimeEvent,
  handler: (payload: T) => void,
): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  const generation = authSession.generation();
  const connection = connect(), attempt = socketGeneration;
  void connection.then((s) => {
    if (cancelled || !s || attempt !== socketGeneration || generation !== authSession.generation()) return;
    s.on(event, handler);
    unsub = () => s.off(event, handler);
  });
  return () => {
    cancelled = true;
    unsub?.();
  };
}

/**
 * Drop the socket on sign-out. Safe to call when nothing's connected.
 */
export function disconnectSocket(): void {
  socketGeneration++;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  connectingPromise = null;
}
