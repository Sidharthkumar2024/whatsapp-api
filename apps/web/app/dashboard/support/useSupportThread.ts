import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiClientError } from "../../../src/lib/api";

const REFRESH_INTERVAL_MS = 10_000;

export function useSupportThread<T extends { status: string; messages: Array<{ id: string }> }>(path: string | null, revision: number, fallback: string) {
  const [loaded, setLoaded] = useState<{ path: string; detail: T } | null>(null);
  const [failure, setFailure] = useState<{ path: string; message: string } | null>(null);
  const detail = loaded?.path === path ? loaded?.detail ?? null : null;
  const loadError = failure?.path === path ? failure?.message ?? null : null;
  const stream = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const latestMessage = detail?.messages.at(-1)?.id;

  useLayoutEffect(() => { followLatest.current = true; }, [path]);
  useLayoutEffect(() => {
    const element = stream.current;
    if (element && followLatest.current) element.scrollTop = element.scrollHeight;
  }, [path, latestMessage]);

  useEffect(() => {
    if (!path) return;
    const ticketPath = path;
    const controller = new AbortController();
    let loading = false;
    let closed = false;
    let timer: number | undefined;

    async function refresh(initial = false) {
      if (loading || controller.signal.aborted || (!initial && (closed || document.visibilityState !== "visible"))) return;
      loading = true;
      try {
        const next = await api.get<T>(ticketPath, { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        closed = next.status === "CLOSED";
        if (closed) window.clearInterval(timer);
        setLoaded({ path: ticketPath, detail: next });
        setFailure(null);
      } catch (error) {
        if (controller.signal.aborted) return;
        setFailure({ path: ticketPath, message: error instanceof ApiClientError ? error.message : fallback });
      } finally {
        loading = false;
      }
    }

    const refreshVisible = () => { void refresh(); };
    void refresh(true);
    timer = window.setInterval(refreshVisible, REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [path, revision, fallback]);

  function rememberScroll() {
    const element = stream.current;
    if (element) followLatest.current = element.scrollHeight - element.clientHeight - element.scrollTop < 32;
  }

  return { detail, loadError, stream, rememberScroll };
}
