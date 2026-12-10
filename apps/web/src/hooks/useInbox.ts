"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession, getBrowserAccessToken, tokenStore } from "../lib/api";
import { resolveApiBase } from "../lib/apiBase";
import { isPlatformSessionOrigin } from "../lib/platformOrigins";

// useInbox (T-103). WS-first realtime updates with a polling fallback so
// the page works on any network that blocks WebSocket upgrades. The hook
// owns three things:
//
//   1. Initial fetch + manual refresh.
//   2. A socket.io subscription scoped to the current tenant (server-
//      side rooms keep us from seeing other tenants' traffic).
//   3. A polling timer that ticks every POLL_INTERVAL_MS only while the
//      socket is NOT connected. This is the fallback — no double work
//      when the WS is healthy.

const POLL_INTERVAL_MS = 15_000;
const WS_PATH = "/realtime";

interface UseInboxOptions<T> {
  endpoint: string;
  enabled?: boolean;
  scopeKey?: string;
}

interface UseInboxResult<T> {
  data: T[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  realtimeConnected: boolean;
  sessionChanged: boolean;
}

function getApiBase(): string {
  return resolveApiBase();
}

export function useInbox<T>({
  endpoint,
  enabled = true,
  scopeKey = "",
}: UseInboxOptions<T>): UseInboxResult<T> {
  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dataScope, setDataScope] = useState<string | null>(null);
  const [errorScope, setErrorScope] = useState<string | null>(null);
  const resultScope = `${scopeKey}:${endpoint}`;
  const [session] = useState(captureBrowserSession);
  const [invalidated, setInvalidated] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const pendingRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled || invalidated) return;
    if (!browserSessionIsCurrent(session)) { setInvalidated(true); return; }
    pendingRequest.current?.abort();
    const request = new AbortController();
    pendingRequest.current = request;
    setLoading(true);
    try {
      const list = await api.get<T[]>(endpoint, { signal: request.signal });
      if (request.signal.aborted) return;
      setData(list);
      setDataScope(resultScope);
      setError(null);
      setErrorScope(null);
    } catch (e) {
      if (request.signal.aborted) return;
      setError(e instanceof ApiClientError ? e.message : "Failed to load");
      setErrorScope(resultScope);
    } finally {
      if (pendingRequest.current === request) {
        pendingRequest.current = null;
        setLoading(false);
      }
    }
  }, [endpoint, enabled, invalidated, resultScope, session]);

  useEffect(() => {
    const changed = () => {
      if (browserSessionIsCurrent(session)) return;
      pendingRequest.current?.abort();
      setInvalidated(true);
      setData([]);
      setDataScope(null);
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, changed);
    window.addEventListener("storage", changed);
    return () => { window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, changed); window.removeEventListener("storage", changed); };
  }, [session]);

  // Initial fetch + manual triggers (re-runs when endpoint changes).
  useEffect(() => {
    if (!enabled || invalidated) return;
    void refresh();
    return () => {
      pendingRequest.current?.abort();
      pendingRequest.current = null;
    };
  }, [refresh, enabled, invalidated]);

  // WS subscription. Connects with the current access token; the server
  // re-validates against the T-090 auth cache, so a logged-out token
  // can't keep a socket open.
  useEffect(() => {
    if (!enabled || invalidated) return;
    const token = tokenStore.getAccess();
    if (!token) return;

    const socket = io(getApiBase(), {
      path: WS_PATH,
      transports: ["websocket", "polling"],
      auth: (authorize) => {
        void getBrowserAccessToken().then((access) => authorize(access ? { token: access } : {}));
      },
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10_000,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setRealtimeConnected(true);
      void refresh();
    });
    socket.on("disconnect", (reason) => {
      setRealtimeConnected(false);
      if (reason === "io server disconnect" && isPlatformSessionOrigin()) {
        void getBrowserAccessToken(true).then((access) => {
          if (access && socketRef.current === socket) socket.connect();
        });
      }
    });
    socket.on("connect_error", () => setRealtimeConnected(false));

    // Any of these events can change the list — easiest correctness move
    // is a full refetch. At scale, swap to delta updates per event.
    const events = [
      "message:received",
      "message:sent",
      "message:status",
      "conversation:updated",
      "conversation:assigned",
    ];
    for (const ev of events) {
      socket.on(ev, () => void refresh());
    }

    return () => {
      socket.disconnect();
      socketRef.current = null;
      setRealtimeConnected(false);
    };
  }, [refresh, enabled, invalidated]);

  // Polling fallback — only while WS is NOT connected. The dependency
  // on realtimeConnected reschedules the interval at the right times.
  useEffect(() => {
    if (!enabled || invalidated) return;
    if (realtimeConnected) return;
    const id = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [refresh, enabled, realtimeConnected, invalidated]);

  // Realtime events are hints, not a durable history. A suspended tab can
  // miss a receipt while its socket still appears connected. Reconcile the
  // saved list (and the open thread) when the operator returns or reconnects.
  useEffect(() => {
    if (!enabled || invalidated) return;
    const resume = () => {
      if (document.visibilityState !== "hidden") void refresh();
    };
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refresh, enabled, invalidated]);

  const currentData = dataScope === resultScope;
  const currentError = errorScope === resultScope;
  return { data: currentData && !invalidated ? data : [], loading: enabled && !invalidated && (loading || (!currentData && !currentError)), error: currentError ? error : null, refresh, realtimeConnected,
    sessionChanged: invalidated || !browserSessionIsCurrent(session) };
}
