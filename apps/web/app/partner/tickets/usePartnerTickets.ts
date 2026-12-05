"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";

export type Status = "NEW" | "OPEN" | "PENDING_CUSTOMER" | "RESOLVED" | "CLOSED";
export type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export interface TicketSummary {
  id: string; subject: string; status: Status; priority: Priority; createdAt: string;
  updatedAt: string; lastRepliedAt: string | null; resolvedAt: string | null;
  tenant: { id: string; name: string }; _count: { messages: number };
}
interface TicketDetail extends TicketSummary {
  messages: Array<{ id: string; senderType: "CUSTOMER" | "PARTNER" | "SYSTEM"; senderUserId: string | null; content: string; internalNote: boolean; createdAt: string }>;
}
const blankDraft = { reply: "", internal: false };
export function usePartnerTickets(enabled: boolean) {
  const [session] = useState(captureBrowserSession);
  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [selectedId, setSelected] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<TicketDetail | null>(null);
  const [drafts, setDrafts] = useState<Record<string, typeof blankDraft>>({});
  const [listErr, setListErr] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ id: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [accountChanged, setAccountChanged] = useState(false);
  const selected = useRef<string | null>(null);
  const mounted = useRef(false);
  const listGeneration = useRef(0);
  const detailGeneration = useRef(0);
  const listAbort = useRef<AbortController | null>(null);
  const detailAbort = useRef<AbortController | null>(null);
  const mutation = useRef(false);
  const current = useCallback(() => mounted.current && browserSessionIsCurrent(session), [session]);

  const selectTicket = useCallback((id: string | null) => {
    if (selected.current === id) return;
    detailAbort.current?.abort(); detailGeneration.current += 1;
    selected.current = id; setSelected(id); setFailure(null);
  }, []);

  const refreshList = useCallback(async () => {
    if (!current()) return;
    const request = ++listGeneration.current;
    listAbort.current?.abort(); const controller = new AbortController(); listAbort.current = controller;
    setBusy(true); setListErr(null);
    try {
      const data = await api.get<TicketSummary[]>("/api/v1/partner/tickets", { signal: controller.signal });
      if (!current() || request !== listGeneration.current) return;
      setTickets(data);
      if (!data.some(ticket => ticket.id === selected.current)) selectTicket(data[0]?.id ?? null);
    } catch (error) {
      if (current() && !controller.signal.aborted && request === listGeneration.current) setListErr(error instanceof ApiClientError ? error.message : "Failed to load tickets.");
    } finally { if (current() && request === listGeneration.current) setBusy(false); }
  }, [current, selectTicket]);

  const loadDetail = useCallback(async (id: string) => {
    if (!current() || selected.current !== id) return;
    const request = ++detailGeneration.current;
    detailAbort.current?.abort(); const controller = new AbortController(); detailAbort.current = controller;
    setDetailLoading(true); setFailure(null);
    try {
      const data = await api.get<TicketDetail>(`/api/v1/partner/tickets/${encodeURIComponent(id)}`, { signal: controller.signal });
      if (current() && !controller.signal.aborted && request === detailGeneration.current && selected.current === id && data.id === id) setLoaded(data);
    } catch (error) {
      if (current() && !controller.signal.aborted && request === detailGeneration.current && selected.current === id) setFailure({ id, message: error instanceof ApiClientError ? error.message : "Failed to load ticket." });
    } finally { if (current() && request === detailGeneration.current) setDetailLoading(false); }
  }, [current]);

  useEffect(() => {
    mounted.current = true;
    const changed = () => {
      if (browserSessionIsCurrent(session)) return;
      listAbort.current?.abort(); detailAbort.current?.abort(); selected.current = null;
      setAccountChanged(true); setTickets([]); setLoaded(null); setDrafts({}); setSelected(null);
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, changed); window.addEventListener("storage", changed);
    return () => { mounted.current = false; listAbort.current?.abort(); detailAbort.current?.abort(); window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, changed); window.removeEventListener("storage", changed); };
  }, [session]);
  useEffect(() => { if (enabled) void refreshList(); }, [enabled, refreshList]);
  useEffect(() => {
    if (!selectedId || !enabled) return;
    void loadDetail(selectedId);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible" && !mutation.current) void loadDetail(selectedId); }, 10_000);
    return () => { window.clearInterval(timer); detailAbort.current?.abort(); };
  }, [selectedId, enabled, loadDetail]);

  const detail = loaded?.id === selectedId ? loaded : null;
  const draft = selectedId ? drafts[selectedId] ?? blankDraft : blankDraft;
  const updateDraft = (patch: Partial<typeof blankDraft>) => {
    if (!current() || !selected.current) return;
    const id = selected.current;
    setDrafts(previous => ({ ...previous, [id]: { ...(previous[id] ?? blankDraft), ...patch } }));
  };

  async function mutate(kind: "reply" | "status" | "priority", value?: Status | Priority) {
    const id = selected.current;
    if (!id || detail?.id !== id || mutation.current || !current()) return;
    if (kind === "reply" && (!draft.reply.trim() || draft.reply.length > 8000 || detail.status === "CLOSED")) return;
    mutation.current = true; setSending(true); setFailure(null);
    try {
      if (kind === "reply") await api.post(`/api/v1/partner/tickets/${encodeURIComponent(id)}/replies`, { content: draft.reply, internalNote: draft.internal });
      else await api.patch(`/api/v1/partner/tickets/${encodeURIComponent(id)}`, { [kind]: value });
      if (!current()) return;
      if (kind === "reply") setDrafts(previous => previous[id]?.reply === draft.reply && previous[id]?.internal === draft.internal ? { ...previous, [id]: blankDraft } : previous);
      await Promise.all([refreshList(), selected.current === id ? loadDetail(id) : Promise.resolve()]);
    } catch (error) {
      if (current()) setFailure({ id, message: error instanceof ApiClientError ? error.message : "Ticket update failed. Your draft is kept." });
    } finally { mutation.current = false; if (current()) setSending(false); }
  }

  return { tickets, selectedId, selectTicket, detail, detailLoading, listErr, detailErr: failure?.id === selectedId ? failure.message : null,
    busy, sending, accountChanged, reply: draft.reply, internal: draft.internal, refreshList,
    retryDetail: () => selectedId && void loadDetail(selectedId), setReply: (reply: string) => updateDraft({ reply }), setInternal: (internal: boolean) => updateDraft({ internal }),
    handleSendReply: (event: FormEvent) => { event.preventDefault(); void mutate("reply"); }, handleStatus: (status: Status) => mutate("status", status), handlePriority: (priority: Priority) => mutate("priority", priority) };
}
