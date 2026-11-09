"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";
import { api, uploadInboxMedia, API_BASE } from "../lib/api";
import { resolveSendKind, previewText } from "../lib/inboxFormat";
import { useInbox } from "../hooks/useInbox";
import { platformAppHref } from "../lib/platformOrigins";
import { FollowUpComposer } from "./FollowUpComposer";
import {
  ArrowLeft,
  CalendarClock,
  ClipboardList,
  FileText,
  Info,
  MapPin,
  MessageCircle,
  Moon,
  Paperclip,
  Reply,
  Search,
  Send,
  Smile,
  SmilePlus,
  Sparkles,
  Sun,
  X,
} from "lucide-react";

// WhatsApp-styled two-pane inbox: conversation list (left) + message thread
// with chat bubbles (right), in both light and dark themes. Reuses the
// existing data layer — useInbox for the list, GET /conversations/:id for the
// thread, POST /conversations/:id/messages to reply — so no backend change.

interface ConvoListItem {
  id: string;
  isActive: boolean;
  lastMessageAt: string | null;
  labels: string[];
  channel?: "WHATSAPP" | "INSTAGRAM" | "FACEBOOK" | "WEBCHAT";
  contact: { id: string; name: string; phoneNumber: string };
  agent: { id: string; name: string } | null;
  messages: Array<{
    id: string;
    content: string;
    direction: "INBOUND" | "OUTBOUND";
    createdAt: string;
    mediaType?: string | null;
  }>;
}

interface ReplyToSnippet {
  id: string;
  content: string;
  direction: "INBOUND" | "OUTBOUND";
  mediaType?: string | null;
}

interface ThreadMessage {
  id: string;
  content: string;
  direction: "INBOUND" | "OUTBOUND";
  createdAt: string;
  status?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  reactions?: { emoji: string; from: string }[] | null;
  replyTo?: ReplyToSnippet | null;
}

interface ConvoDetail {
  id: string;
  contact: { id: string; name: string; phoneNumber: string };
  agent: { id: string; name: string } | null;
  messages: ThreadMessage[];
}

interface FormItem {
  id: string;
  name: string;
  status: string;
}

// Turn plain message text into React nodes with clickable http(s) links —
// WhatsApp auto-links URLs, and it makes the maps links on shared locations
// (and any pasted link) tappable.
const URL_SPLIT = /(https?:\/\/[^\s]+)/g;
function linkify(text: string) {
  return text.split(URL_SPLIT).map((part, i) => {
    if (!/^https?:\/\//.test(part)) return <span key={i}>{part}</span>;
    // Don't swallow punctuation that trails a URL in a sentence ("…link).").
    const trailing = part.match(/[.,);\]!?}>'"]+$/)?.[0] ?? "";
    const url = trailing ? part.slice(0, part.length - trailing.length) : part;
    return (
      <span key={i}>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="break-all underline"
        >
          {url}
        </a>
        {trailing}
      </span>
    );
  });
}

// A small, dependency-free set of common emojis for the composer picker.
const EMOJIS = [
  "😀",
  "😂",
  "🙂",
  "😍",
  "😊",
  "😉",
  "😎",
  "🤔",
  "😅",
  "😢",
  "😭",
  "😡",
  "🥳",
  "😴",
  "🙈",
  "👀",
  "👍",
  "🙏",
  "👏",
  "🙌",
  "👋",
  "💪",
  "🤝",
  "✍️",
  "❤️",
  "🔥",
  "✅",
  "💯",
  "⭐",
  "🎉",
  "🚀",
  "💡",
  "📌",
  "📷",
  "📞",
  "📍",
  "⏰",
  "💐",
  "🎯",
  "🥰",
];

// Quick reactions offered on a message (WhatsApp's default reaction row).
const REACT_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

type Assignment = "all" | "mine" | "unassigned";

// --- Power tools ported from the previous card-grid inbox --------------------
// Same endpoints and payload shapes; surfaced here as a contact-details side
// panel (WhatsApp's own contact-info pattern, and the "AI summary + Convert to
// lead" card from the editorial Business Panel mockup).

interface Sentiment {
  label: "positive" | "neutral" | "negative";
  score: number;
  summary: string;
}

interface Summary {
  summary: string;
  bullets: string[];
}

interface Note {
  id: string;
  body: string;
  authorName: string;
  createdAt: string;
}

type LeadFields = Record<string, string | number | boolean | null>;

interface AgentRouteSuggestion {
  agentId: string;
  agentName: string;
  openConversationCount: number;
  reasoning: string;
  source: "ai" | "fallback";
}

const SENTIMENT_STYLE: Record<Sentiment["label"], string> = {
  positive: "bg-[#d9fdd3] text-[#0a7a3d] dark:bg-[#005c4b] dark:text-[#d9fdd3]",
  neutral: "bg-slate-100 text-slate-600 dark:bg-[#2a3942] dark:text-[#8696a0]",
  negative: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300",
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function fmtTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function fmtDay(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yst = new Date();
  yst.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (same(d, today)) return "Today";
  if (same(d, yst)) return "Yesterday";
  return d.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// A deterministic pastel avatar colour per contact (no clock/random needed).
const AVATAR_COLORS = [
  "#00a884",
  "#128c7e",
  "#25d366",
  "#34b7f1",
  "#6b7cff",
  "#a15ecb",
  "#e5645e",
  "#e59866",
  "#5b9bd5",
  "#6fbf73",
];
function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function useTheme(): { dark: boolean; toggle: () => void } {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const stored =
      typeof window !== "undefined" ? localStorage.getItem("nx-theme") : null;
    const isDark = stored
      ? stored === "dark"
      : document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", isDark);
    setDark(isDark);
  }, []);
  const toggle = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("nx-theme", next ? "dark" : "light");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  return { dark, toggle };
}

const CHANNEL_LABEL: Record<string, string> = {
  WHATSAPP: "WA",
  INSTAGRAM: "IG",
  FACEBOOK: "FB",
  WEBCHAT: "WEB",
};

export function WhatsAppInbox({
  user,
  agentPortal,
  numberId,
}: {
  user: AuthUserPublic;
  agentPortal: boolean;
  numberId?: string;
}) {
  const { dark, toggle } = useTheme();
  const [assignment, setAssignment] = useState<Assignment>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [thread, setThread] = useState<ConvoDetail | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sendingLocation, setSendingLocation] = useState(false);
  const [attachErr, setAttachErr] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [reactTarget, setReactTarget] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Contact-details panel (the ported power tools). Keyed per-conversation so
  // switching threads never shows another contact's AI output.
  const [panelOpen, setPanelOpen] = useState(false);
  const [sentiment, setSentiment] = useState<Sentiment | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [lead, setLead] = useState<LeadFields | null>(null);
  const [route, setRoute] = useState<AgentRouteSuggestion | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteDraft, setNoteDraft] = useState("");
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [showFormPicker, setShowFormPicker] = useState(false);
  const [forms, setForms] = useState<FormItem[]>([]);
  const [formsLoaded, setFormsLoaded] = useState(false);
  const [sendingFormId, setSendingFormId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState<string | null>(null);

  const inboxEndpoint = useMemo(() => {
    const params = new URLSearchParams({ limit: "50" });
    if (user.role === "AGENT") params.set("assignedToMe", "true");
    else if (assignment !== "all") params.set("assignment", assignment);
    if (numberId) {
      params.set("wabaNumberId", numberId);
      params.set("includePrimaryFallback", "true");
    }
    return `/api/v1/conversations?${params.toString()}`;
  }, [user.role, assignment, numberId]);

  const {
    data: convos,
    loading: listLoading,
    error: listError,
    refresh,
    realtimeConnected,
  } = useInbox<ConvoListItem>({
    endpoint: inboxEndpoint,
    enabled: true,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return convos;
    return convos.filter(
      (c) =>
        c.contact.name.toLowerCase().includes(q) ||
        c.contact.phoneNumber.toLowerCase().includes(q) ||
        (c.messages[0]?.content ?? "").toLowerCase().includes(q),
    );
  }, [convos, search]);

  const loadThread = useCallback(async (id: string) => {
    setThreadLoading(true);
    setErr(null);
    try {
      const detail = await api.get<ConvoDetail>(`/api/v1/conversations/${id}`);
      setThread(detail);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load conversation.");
      setThread(null);
    } finally {
      setThreadLoading(false);
    }
  }, []);

  const loadNotes = useCallback(async (id: string) => {
    try {
      setNotes(await api.get<Note[]>(`/api/v1/conversations/${id}/notes`));
    } catch {
      setNotes([]);
    }
  }, []);

  /** Run one AI tool against the open conversation. Each returns its own
   *  shape, so the caller applies the result. Errors surface in the panel
   *  rather than throwing — AI is assistive, never blocking. */
  const runTool = useCallback(
    async <T,>(key: string, path: string, apply: (data: T) => void) => {
      if (!selectedId || toolBusy) return;
      setToolBusy(key);
      setErr(null);
      try {
        apply(await api.post<T>(`/api/v1/conversations/${selectedId}/${path}`));
      } catch (e) {
        setErr(e instanceof Error ? e.message : `${key} failed`);
      } finally {
        setToolBusy(null);
      }
    },
    [selectedId, toolBusy],
  );

  const addNote = useCallback(async () => {
    const body = noteDraft.trim();
    if (!body || !selectedId) return;
    try {
      await api.post(`/api/v1/conversations/${selectedId}/notes`, { body });
      setNoteDraft("");
      await loadNotes(selectedId);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Add note failed");
    }
  }, [noteDraft, selectedId, loadNotes]);

  const deleteNote = useCallback(
    async (noteId: string) => {
      if (!selectedId) return;
      try {
        await api.delete(`/api/v1/conversations/${selectedId}/notes/${noteId}`);
        await loadNotes(selectedId);
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Delete note failed");
      }
    },
    [selectedId, loadNotes],
  );

  // Load the thread when a conversation is picked. Switching conversations
  // clears every per-contact tool result — stale AI output attributed to the
  // wrong customer would be worse than showing nothing.
  useEffect(() => {
    setSentiment(null);
    setSummary(null);
    setLead(null);
    setRoute(null);
    setNotes([]);
    setNoteDraft("");
    // Composer state is per-conversation: carrying a half-typed draft or an
    // open "replying to" quote across a switch would mis-send to / leak the
    // wrong contact. Reset both when the selected conversation changes.
    setDraft("");
    setReplyTo(null);
    if (selectedId) {
      void loadThread(selectedId);
      void loadNotes(selectedId);
    } else {
      setThread(null);
    }
  }, [selectedId, loadThread, loadNotes]);

  // Keep the open thread fresh when the list re-fetches (new inbound message).
  useEffect(() => {
    if (selectedId && realtimeConnected) void loadThread(selectedId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convos]);

  // Auto-scroll to the newest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread?.messages.length, selectedId]);

  const selectedConvo = useMemo(
    () => convos.find((c) => c.id === selectedId) ?? null,
    [convos, selectedId],
  );

  const openFormPicker = useCallback(async () => {
    setFormError(null);
    setShowFormPicker((v) => !v);
    if (formsLoaded) return;
    try {
      const all = await api.get<FormItem[]>("/api/v1/whatsapp-forms");
      setForms(all.filter((f) => f.status === "PUBLISHED"));
      setFormsLoaded(true);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Could not load forms.");
    }
  }, [formsLoaded]);

  const sendForm = useCallback(
    async (formId: string) => {
      if (!selectedConvo || !selectedId) return;
      setSendingFormId(formId);
      setFormError(null);
      try {
        await api.post(`/api/v1/whatsapp-forms/${formId}/send`, {
          contactId: selectedConvo.contact.id,
        });
        setShowFormPicker(false);
        await loadThread(selectedId);
      } catch (e) {
        setFormError(e instanceof Error ? e.message : "Could not send form.");
      } finally {
        setSendingFormId(null);
      }
    },
    [selectedConvo, selectedId, loadThread],
  );

  const send = useCallback(async () => {
    const body = draft.trim();
    if (!body || !selectedId || sending) return;
    setSending(true);
    setErr(null);
    try {
      await api.post(`/api/v1/conversations/${selectedId}/messages`, {
        body,
        ...(replyTo ? { replyToMessageId: replyTo.id } : {}),
      });
      setDraft("");
      setReplyTo(null);
      await loadThread(selectedId);
      void refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to send.");
    } finally {
      setSending(false);
    }
  }, [draft, selectedId, sending, replyTo, loadThread, refresh]);

  // Attach + send a media message (image / video / document). Uploads to the
  // public media store, then sends via /reply (which accepts mediaUrl). The
  // current draft, if any, rides along as the caption.
  const handleAttach = useCallback(
    async (file: File) => {
      if (!selectedId || uploading) return;
      const kind = resolveSendKind(file.type);
      if (!kind) {
        setAttachErr(
          "Unsupported file type. Send a JPG/PNG image, MP4/3GP video, MP3/OGG/AAC/M4A/AMR audio, or PDF / Word / Excel / TXT document.",
        );
        return;
      }
      setUploading(true);
      setAttachErr(null);
      try {
        const { url } = await uploadInboxMedia(file, kind);
        // WhatsApp (and Meta) do NOT support a caption on audio. So for audio we
        // never consume the composer text as a caption — it would be stripped on
        // the wire and hidden in the thread (silent loss). Instead we send the
        // voice note alone and LEAVE the draft in the composer so the agent can
        // send it as a separate text message. Image/video/document keep captions.
        const caption = kind === "audio" ? "" : draft.trim();
        await api.post(`/api/v1/conversations/${selectedId}/reply`, {
          body: caption,
          mediaUrl: url,
          mediaType: kind,
          ...(replyTo ? { replyToMessageId: replyTo.id } : {}),
        });
        if (kind !== "audio") setDraft("");
        setReplyTo(null);
        await loadThread(selectedId);
        void refresh();
      } catch (e) {
        setAttachErr(
          e instanceof Error ? e.message : "Failed to send attachment.",
        );
      } finally {
        setUploading(false);
      }
    },
    [selectedId, uploading, draft, replyTo, loadThread, refresh],
  );

  // Share the agent's current location as a WhatsApp location pin.
  const sendLocation = useCallback(() => {
    if (!selectedId || sendingLocation) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setAttachErr("Location isn't available in this browser.");
      return;
    }
    setSendingLocation(true);
    setAttachErr(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await api.post(`/api/v1/conversations/${selectedId}/location`, {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
          await loadThread(selectedId);
          void refresh();
        } catch (e) {
          setAttachErr(
            e instanceof Error ? e.message : "Failed to send location.",
          );
        } finally {
          setSendingLocation(false);
        }
      },
      (err) => {
        setAttachErr(err.message || "Could not get your location.");
        setSendingLocation(false);
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }, [selectedId, sendingLocation, loadThread, refresh]);

  // React to a message with an emoji (empty string removes the agent's reaction).
  const react = useCallback(
    async (messageId: string, emoji: string) => {
      if (!selectedId) return;
      setReactTarget(null);
      try {
        await api.post(`/api/v1/conversations/${selectedId}/react`, {
          messageId,
          emoji,
        });
        await loadThread(selectedId);
      } catch (e) {
        setAttachErr(e instanceof Error ? e.message : "Failed to react.");
      }
    },
    [selectedId, loadThread],
  );

  const suggest = useCallback(async () => {
    if (!selectedId || suggesting) return;
    setSuggesting(true);
    try {
      const list = await api.post<Array<{ id: string; text: string }>>(
        `/api/v1/conversations/${selectedId}/ai-reply-suggest`,
      );
      const first = list?.[0]?.text;
      if (first) setDraft(first);
    } catch {
      /* AI is best-effort; ignore failures silently in the composer */
    } finally {
      setSuggesting(false);
    }
  }, [selectedId, suggesting]);

  // Group thread messages by day for the sticky date chips.
  const grouped = useMemo(() => {
    const out: Array<{ day: string; items: ThreadMessage[] }> = [];
    for (const m of thread?.messages ?? []) {
      const day = fmtDay(m.createdAt);
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(m);
      else out.push({ day, items: [m] });
    }
    return out;
  }, [thread]);

  return (
    <div className="-m-4 flex h-[calc(100vh-4rem)] overflow-hidden rounded-none border border-[#e4e4eb] bg-white text-[#17171f] shadow-[0_1px_2px_rgba(18,18,26,.03)] dark:border-[#2a3942] dark:bg-[#111b21] dark:text-[#e9edef] sm:-m-6 md:m-0 md:h-[calc(100vh-8rem)] md:rounded-[20px]">
      {/* ---------------- Left pane: conversation list ---------------- */}
      <aside
        className={`flex w-full shrink-0 flex-col border-r border-[#e9edef] dark:border-[#2a3942] md:w-[360px] ${
          selectedId ? "hidden md:flex" : "flex"
        }`}
      >
        {/* List header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#ececf1] bg-white px-4 py-3 dark:border-[#2a3942] dark:bg-[#202c33]">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#5c52d6] text-sm font-bold text-white">
              {initials(user.name ?? "Me")}
            </span>
            <span className="text-base font-semibold">Chats</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              title={
                realtimeConnected ? "Realtime connected" : "Polling every 15s"
              }
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                realtimeConnected
                  ? "bg-[#d9fdd3] text-[#0a7a3d] dark:bg-[#005c4b] dark:text-[#d9fdd3]"
                  : "bg-slate-200 text-slate-600 dark:bg-[#2a3942] dark:text-[#8696a0]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  realtimeConnected ? "bg-[#00a884]" : "bg-slate-400"
                }`}
              />
              {realtimeConnected ? "Live" : "Polling"}
            </span>
            <button
              type="button"
              onClick={toggle}
              title={dark ? "Switch to light mode" : "Switch to dark mode"}
              aria-label="Toggle theme"
              className="grid h-8 w-8 place-items-center rounded-lg text-[#777783] hover:bg-black/5 dark:text-[#b6b6c1] dark:hover:bg-white/10"
            >
              {dark ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {numberId && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ececf1] px-4 py-2 text-xs dark:border-[#2a3942]">
            <span className="font-medium">Chats for this WhatsApp number</span>
            <a href={platformAppHref("/inbox")} className="font-semibold underline underline-offset-2">All chats</a>
          </div>
        )}

        {/* Search */}
        <div className="bg-white px-3 py-2 dark:bg-[#111b21]">
          <div className="flex items-center gap-2 rounded-xl border border-transparent bg-[#f1f1f5] px-3 py-2 dark:bg-[#202c33]">
            <Search className="h-4 w-4 text-[#8696a0]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search or start a new chat"
              className="w-full bg-transparent text-sm outline-none placeholder:text-[#8696a0]"
            />
          </div>
        </div>

        {/* Assignment tabs (not for the single-agent portal) */}
        {!agentPortal && (
          <div className="flex items-center gap-1 border-b border-[#e9edef] px-3 pb-2 text-xs dark:border-[#2a3942]">
            {(["all", "mine", "unassigned"] as Assignment[]).map((k) => (
              <button
                type="button"
                key={k}
                onClick={() => setAssignment(k)}
                className={`rounded-full px-3 py-1 font-medium capitalize ${
                  assignment === k
                    ? "bg-[#00a884] text-white"
                    : "text-[#667781] hover:bg-[#f0f2f5] dark:text-[#8696a0] dark:hover:bg-[#202c33]"
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        )}

        {/* Conversation rows */}
        <div className="flex-1 overflow-y-auto">
          {listError ? (
            <div role="alert" className="p-6 text-center text-sm text-[#667781] dark:text-[#b7c2c9]">
              <p>{listError}</p>
              <button type="button" onClick={() => void refresh()} className="mt-2 font-semibold underline" disabled={listLoading}>Retry</button>
            </div>
          ) : listLoading && convos.length === 0 ? (
            <p role="status" className="p-6 text-center text-sm text-[#667781] dark:text-[#8696a0]">Loading chats…</p>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#667781] dark:text-[#8696a0]">
              {search.trim() ? "No chats match your search." : numberId ? "No chats for this number yet." : "No conversations yet. Inbound WhatsApp messages will appear here."}
            </div>
          ) : (
            filtered.map((c) => {
              const last = c.messages[0];
              const active = c.id === selectedId;
              return (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors ${
                    active
                      ? "bg-[#f0f2f5] dark:bg-[#2a3942]"
                      : "hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
                  }`}
                >
                  <span
                    className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-base font-semibold text-white"
                    style={{ backgroundColor: avatarColor(c.contact.id) }}
                  >
                    {initials(c.contact.name)}
                  </span>
                  <span className="min-w-0 flex-1 border-b border-[#f0f2f5] pb-2.5 dark:border-[#222d34]">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">
                        {c.contact.name}
                      </span>
                      <span className="shrink-0 text-[11px] text-[#667781] dark:text-[#8696a0]">
                        {fmtTime(c.lastMessageAt)}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-sm text-[#667781] dark:text-[#8696a0]">
                      {c.channel && c.channel !== "WHATSAPP" && (
                        <span className="rounded-md border border-[#dedee7] bg-white px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-[#6c6c78] dark:border-[#3a4650] dark:bg-[#202c33] dark:text-[#aebac1]">
                          {CHANNEL_LABEL[c.channel] ?? c.channel}
                        </span>
                      )}
                      <span className="truncate">
                        {last
                          ? `${last.direction === "OUTBOUND" ? "You: " : ""}${previewText(last)}`
                          : "No messages yet"}
                      </span>
                      {!c.agent && (
                        <span className="ml-auto shrink-0 rounded-full bg-amber-100 px-1.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                          new
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* ---------------- Right pane: message thread ---------------- */}
      <section
        className={`flex-1 flex-col ${selectedId ? "flex" : "hidden md:flex"}`}
      >
        {!selectedConvo ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#f8f9fa] text-center dark:bg-[#222e35]">
            <div className="grid h-20 w-20 place-items-center rounded-full bg-[#eeedff] text-[#5c52d6]">
              <MessageCircle className="h-8 w-8" />
            </div>
            <p className="max-w-xs text-sm text-[#667781] dark:text-[#8696a0]">
              Select a conversation to view the chat. Replies send over WhatsApp
              through your connected number.
            </p>
          </div>
        ) : (
          <>
            {/* Thread header */}
            <div className="flex items-center gap-3 bg-[#f0f2f5] px-4 py-2.5 dark:bg-[#202c33]">
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="nx-icon-button -ml-2 md:hidden"
                aria-label="Back"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <span
                className="grid h-10 w-10 place-items-center rounded-full text-sm font-semibold text-white"
                style={{
                  backgroundColor: avatarColor(selectedConvo.contact.id),
                }}
              >
                {initials(selectedConvo.contact.name)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">
                  {selectedConvo.contact.name}
                </div>
                <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                  {selectedConvo.contact.phoneNumber}
                  {selectedConvo.agent
                    ? ` · ${selectedConvo.agent.name}`
                    : " · Unassigned"}
                </div>
              </div>
              {selectedConvo.labels?.length > 0 && (
                <div className="hidden items-center gap-1 sm:flex">
                  {selectedConvo.labels.slice(0, 3).map((l) => (
                    <span
                      key={l}
                      className="rounded-full bg-[#00a884]/10 px-2 py-0.5 text-[11px] text-[#0a7a3d] dark:text-[#7fe0b6]"
                    >
                      {l}
                    </span>
                  ))}
                </div>
              )}
              {sentiment && (
                <span
                  title={sentiment.summary}
                  className={`hidden rounded-full px-2 py-0.5 text-[11px] font-medium capitalize sm:inline ${SENTIMENT_STYLE[sentiment.label]}`}
                >
                  {sentiment.label}
                </span>
              )}
              <button
                type="button"
                onClick={() => setPanelOpen((v) => !v)}
                aria-label="Contact details"
                title="Contact details + AI tools"
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl transition ${
                  panelOpen
                    ? "bg-[#00a884] text-white"
                    : "text-[#54656f] hover:bg-black/5 dark:text-[#8696a0] dark:hover:bg-white/10"
                }`}
              >
                <Info className="h-4 w-4" />
              </button>
            </div>

            {/* Messages on the WhatsApp wallpaper */}
            <div
              ref={scrollRef}
              onDragOver={(e) => {
                if (Array.from(e.dataTransfer.types).includes("Files")) {
                  e.preventDefault();
                  setDragOver(true);
                }
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void handleAttach(file);
              }}
              className={`wa-wallpaper flex-1 overflow-y-auto bg-[#efeae2] px-4 py-4 dark:bg-[#0b141a] ${
                dragOver ? "ring-2 ring-inset ring-[#00a884]" : ""
              }`}
            >
              {threadLoading && !thread ? (
                <div className="py-10 text-center text-sm text-[#667781] dark:text-[#8696a0]">
                  Loading messages…
                </div>
              ) : (
                grouped.map((group) => (
                  <div key={group.day}>
                    <div className="my-3 flex justify-center">
                      <span className="rounded-md bg-white/80 px-2.5 py-1 text-[11px] font-medium text-[#54656f] shadow-sm dark:bg-[#182229] dark:text-[#8696a0]">
                        {group.day}
                      </span>
                    </div>
                    {group.items.map((m) => {
                      const out = m.direction === "OUTBOUND";
                      // Resolve the media src for rendering. Outbound uploads are
                      // already absolute (http(s)); inbound media is stored as a
                      // same-origin RELATIVE path (/api/v1/media/file/…) which we
                      // resolve against the API origin (web :3100 ≠ api :3101).
                      // Anything that isn't http(s) or a single-slash path — e.g.
                      // javascript:/data:/protocol-relative — is dropped so a
                      // crafted mediaUrl can never become a src/href (stored-XSS).
                      const media = ((): string | null => {
                        const raw = m.mediaUrl;
                        if (!raw) return null;
                        if (/^https?:\/\//i.test(raw)) return raw;
                        if (raw.startsWith("/") && !raw.startsWith("//")) {
                          return `${API_BASE}${raw}`;
                        }
                        return null;
                      })();
                      return (
                        <div
                          key={m.id}
                          className={`mb-1.5 flex ${out ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`group relative max-w-[75%] rounded-lg px-2.5 py-1.5 text-sm shadow-sm ${
                              out
                                ? "rounded-tr-none bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]"
                                : "rounded-tl-none bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]"
                            }`}
                          >
                            {m.replyTo && (
                              <div className="mb-1 rounded border-l-2 border-[#06cf9c] bg-black/5 px-2 py-1 dark:bg-white/10">
                                <div className="text-[11px] font-medium text-[#06cf9c]">
                                  {m.replyTo.direction === "OUTBOUND"
                                    ? "You"
                                    : thread?.contact.name || "Contact"}
                                </div>
                                <div className="truncate text-[12px] text-[#667781] dark:text-[#8696a0]">
                                  {previewText(m.replyTo)}
                                </div>
                              </div>
                            )}
                            {media && m.mediaType === "image" && (
                              <button
                                type="button"
                                onClick={() => setLightbox(media)}
                                className="block"
                              >
                                <img
                                  src={media}
                                  alt=""
                                  className="mb-1 max-h-64 cursor-pointer rounded-md object-cover"
                                />
                              </button>
                            )}
                            {media && m.mediaType === "video" && (
                              <video
                                src={media}
                                controls
                                className="mb-1 max-h-64 w-full rounded-md"
                              />
                            )}
                            {media && m.mediaType === "audio" && (
                              <audio
                                src={media}
                                controls
                                preload="metadata"
                                className="mb-1 w-56 max-w-full"
                              />
                            )}
                            {media && m.mediaType === "document" && (
                              <a
                                href={media}
                                target="_blank"
                                rel="noreferrer"
                                className="mb-1 flex items-center gap-2 rounded-md bg-black/5 px-2 py-1.5 dark:bg-white/10"
                              >
                                <FileText className="h-4 w-4 shrink-0" />
                                <span className="truncate underline">
                                  {m.content?.trim() || "Document"}
                                </span>
                              </a>
                            )}
                            {m.content &&
                              m.mediaType !== "document" &&
                              m.mediaType !== "audio" && (
                                <div className="whitespace-pre-wrap break-words">
                                  {linkify(m.content)}
                                </div>
                              )}
                            <div
                              className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] ${
                                out
                                  ? "text-[#667781] dark:text-[#8696a0]"
                                  : "text-[#667781] dark:text-[#8696a0]"
                              }`}
                            >
                              {fmtTime(m.createdAt)}
                              {out && (
                                <span
                                  title={m.status ?? "sent"}
                                  className={
                                    m.status === "READ"
                                      ? "text-[#53bdeb]"
                                      : "text-[#667781] dark:text-[#8696a0]"
                                  }
                                >
                                  ✓✓
                                </span>
                              )}
                            </div>
                            {m.reactions && m.reactions.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {m.reactions.map((r, ri) => (
                                  <span
                                    key={ri}
                                    className="rounded-full bg-black/5 px-1.5 py-0.5 text-xs dark:bg-white/10"
                                  >
                                    {r.emoji}
                                  </span>
                                ))}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => setReplyTo(m)}
                              aria-label="Reply"
                              className="absolute -top-2.5 right-8 hidden rounded-full border border-[#e9edef] bg-white px-1 text-xs shadow-sm group-hover:block dark:border-[#2a3942] dark:bg-[#2a3942]"
                            >
                              <Reply className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setReactTarget((t) =>
                                  t === m.id ? null : m.id,
                                )
                              }
                              aria-label="React"
                              className="absolute -top-2.5 right-1 hidden rounded-full border border-[#e9edef] bg-white px-1 text-xs shadow-sm group-hover:block dark:border-[#2a3942] dark:bg-[#2a3942]"
                            >
                              <SmilePlus className="h-3.5 w-3.5" />
                            </button>
                            {reactTarget === m.id && (
                              <div className="absolute -top-9 right-0 z-10 flex gap-0.5 rounded-full border border-[#e9edef] bg-white px-1.5 py-1 shadow-lg dark:border-[#2a3942] dark:bg-[#233138]">
                                {REACT_EMOJIS.map((e) => (
                                  <button
                                    key={e}
                                    type="button"
                                    onClick={() => void react(m.id, e)}
                                    className="rounded-full px-1 text-base hover:bg-black/5 dark:hover:bg-white/10"
                                  >
                                    {e}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            {err && (
              <div className="bg-red-50 px-4 py-1.5 text-center text-xs text-red-600 dark:bg-red-500/10 dark:text-red-300">
                {err}
              </div>
            )}

            {/* Composer */}
            {attachErr && (
              <div className="bg-[#f0f2f5] px-4 pt-1 text-xs text-red-500 dark:bg-[#202c33]">
                {attachErr}
              </div>
            )}
            {replyTo && (
              <div className="flex items-center gap-2 border-l-4 border-[#06cf9c] bg-[#f0f2f5] px-4 py-1.5 dark:bg-[#202c33]">
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-[#06cf9c]">
                    Replying to{" "}
                    {replyTo.direction === "OUTBOUND"
                      ? "yourself"
                      : thread?.contact.name || "contact"}
                  </div>
                  <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                    {previewText(replyTo)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  aria-label="Cancel reply"
                  className="shrink-0 rounded-full px-2 text-lg text-[#54656f] hover:bg-black/5 dark:text-[#8696a0] dark:hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            <div className="flex items-end gap-2 bg-[#f0f2f5] px-3 py-2.5 dark:bg-[#202c33]">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,video/mp4,video/3gpp,audio/aac,audio/mp4,audio/mpeg,audio/amr,audio/ogg,.mp3,.m4a,.aac,.ogg,.amr,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleAttach(f);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || sending}
                title="Attach image, video or document"
                aria-label="Attach"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg text-[#54656f] hover:bg-black/5 disabled:opacity-50 dark:text-[#8696a0] dark:hover:bg-white/10"
              >
                {uploading ? "…" : <Paperclip className="h-5 w-5" />}
              </button>
              <button
                type="button"
                onClick={sendLocation}
                disabled={sendingLocation || sending}
                title="Send your current location"
                aria-label="Send location"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg text-[#54656f] hover:bg-black/5 disabled:opacity-50 dark:text-[#8696a0] dark:hover:bg-white/10"
              >
                {sendingLocation ? "…" : <MapPin className="h-5 w-5" />}
              </button>
              <button
                type="button"
                onClick={suggest}
                disabled={suggesting}
                title="Draft a reply with AI"
                aria-label="Draft a reply with AI"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg text-[#54656f] hover:bg-black/5 disabled:opacity-50 dark:text-[#8696a0] dark:hover:bg-white/10"
              >
                {suggesting ? "…" : <Sparkles className="h-5 w-5" />}
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowEmoji((v) => !v)}
                  title="Emoji"
                  aria-label="Emoji"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg text-[#54656f] hover:bg-black/5 dark:text-[#8696a0] dark:hover:bg-white/10"
                >
                  <Smile className="h-5 w-5" />
                </button>
                {showEmoji && (
                  <div className="absolute bottom-12 left-0 z-10 grid w-64 grid-cols-8 gap-0.5 rounded-lg border border-[#e9edef] bg-white p-2 shadow-lg dark:border-[#2a3942] dark:bg-[#233138]">
                    {EMOJIS.map((e) => (
                      <button
                        key={e}
                        type="button"
                        onClick={() => {
                          setDraft((d) => d + e);
                          setShowEmoji(false);
                        }}
                        className="rounded p-1 text-lg hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                onPaste={(e) => {
                  const file = Array.from(e.clipboardData?.items ?? [])
                    .find(
                      (it) =>
                        it.kind === "file" && it.type.startsWith("image/"),
                    )
                    ?.getAsFile();
                  if (file) {
                    e.preventDefault();
                    void handleAttach(file);
                  }
                }}
                rows={1}
                placeholder="Type a message"
                className="max-h-32 flex-1 resize-none rounded-2xl bg-white px-4 py-2.5 text-sm outline-none placeholder:text-[#8696a0] dark:bg-[#2a3942] dark:text-[#e9edef]"
              />
              <button
                type="button"
                onClick={send}
                disabled={sending || !draft.trim()}
                aria-label="Send"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#00a884] text-xl text-white transition hover:bg-[#009074] disabled:opacity-50"
              >
                <Send className="h-5 w-5" />
              </button>
            </div>
          </>
        )}
      </section>

      {/* ---------------- Right pane: contact details + AI tools -------------
          The power tools from the previous card-grid inbox, surfaced the way
          WhatsApp surfaces contact info and the editorial Business Panel mockup
          surfaces its "AI summary / Convert to lead" card. */}
      {selectedConvo && panelOpen && (
        <aside className="hidden w-[320px] shrink-0 flex-col overflow-y-auto border-l border-[#e9edef] bg-white dark:border-[#2a3942] dark:bg-[#111b21] lg:flex">
          <div className="flex items-center justify-between bg-[#f0f2f5] px-4 py-2.5 dark:bg-[#202c33]">
            <span className="text-sm font-semibold">Contact details</span>
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              aria-label="Close details"
              className="text-lg text-[#54656f] hover:opacity-70 dark:text-[#8696a0]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-col items-center gap-1 border-b border-[#e9edef] p-5 dark:border-[#2a3942]">
            <span
              className="grid h-20 w-20 place-items-center rounded-full text-2xl font-semibold text-white"
              style={{ backgroundColor: avatarColor(selectedConvo.contact.id) }}
            >
              {initials(selectedConvo.contact.name)}
            </span>
            <p className="mt-2 text-base font-medium">
              {selectedConvo.contact.name}
            </p>
            <p className="text-sm text-[#667781] dark:text-[#8696a0]">
              {selectedConvo.contact.phoneNumber}
            </p>
            <p className="text-xs text-[#667781] dark:text-[#8696a0]">
              {selectedConvo.agent
                ? `Assigned to ${selectedConvo.agent.name}`
                : "Unassigned"}
            </p>
          </div>

          {/* Actions */}
          <div className="border-b border-[#e9edef] p-4 dark:border-[#2a3942]">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8696a0]">
              Actions
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setShowFollowUp(true)}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e9edef] px-2 py-1.5 text-xs font-medium text-[#111b21] transition hover:bg-[#f0f2f5] dark:border-[#2a3942] dark:text-[#e9edef] dark:hover:bg-[#202c33]"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                Schedule follow-up
              </button>
              <button
                type="button"
                onClick={() => void openFormPicker()}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e9edef] px-2 py-1.5 text-xs font-medium text-[#111b21] transition hover:bg-[#f0f2f5] dark:border-[#2a3942] dark:text-[#e9edef] dark:hover:bg-[#202c33]"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                Send form
              </button>
            </div>
            {showFormPicker && (
              <div className="mt-2 rounded-lg border border-[#e9edef] p-2 dark:border-[#2a3942]">
                {!formsLoaded ? (
                  <p className="px-1 py-0.5 text-xs text-[#8696a0]">
                    Loading forms…
                  </p>
                ) : forms.length === 0 ? (
                  <p className="px-1 py-0.5 text-xs text-[#8696a0]">
                    No published forms yet.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-0.5">
                    {forms.map((f) => (
                      <li key={f.id}>
                        <button
                          onClick={() => void sendForm(f.id)}
                          disabled={sendingFormId !== null}
                          className="w-full truncate rounded-md px-2 py-1 text-left text-xs text-[#111b21] transition hover:bg-[#f0f2f5] disabled:opacity-50 dark:text-[#e9edef] dark:hover:bg-[#202c33]"
                        >
                          {sendingFormId === f.id ? "Sending…" : f.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {formError && (
              <p className="mt-2 text-xs text-red-500">{formError}</p>
            )}
          </div>

          {/* AI tools */}
          <div className="border-b border-[#e9edef] p-4 dark:border-[#2a3942]">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8696a0]">
              AI tools
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  [
                    "sentiment",
                    "Sentiment",
                    "ai-sentiment",
                    (d: unknown) => setSentiment(d as Sentiment),
                  ],
                  [
                    "summary",
                    "Summarize",
                    "ai-summary",
                    (d: unknown) => setSummary(d as Summary),
                  ],
                  [
                    "lead",
                    "Extract lead",
                    "ai-extract-lead",
                    (d: unknown) => setLead(d as LeadFields),
                  ],
                  [
                    "route",
                    "Route agent",
                    "ai-route-agent",
                    (d: unknown) => setRoute(d as AgentRouteSuggestion),
                  ],
                ] as const
              ).map(([key, label, path, apply]) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => void runTool(key, path, apply)}
                  disabled={toolBusy !== null}
                  className="rounded-lg border border-[#e9edef] px-2 py-1.5 text-xs font-medium text-[#111b21] transition hover:bg-[#f0f2f5] disabled:opacity-50 dark:border-[#2a3942] dark:text-[#e9edef] dark:hover:bg-[#202c33]"
                >
                  {toolBusy === key ? (
                    "…"
                  ) : (
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5" />
                      {label}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {sentiment && (
              <div className="mt-3 rounded-lg bg-[#f0f2f5] p-2.5 dark:bg-[#202c33]">
                <span
                  className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${SENTIMENT_STYLE[sentiment.label]}`}
                >
                  {sentiment.label} · {Math.round(sentiment.score * 100)}%
                </span>
                <p className="mt-1.5 text-xs text-[#667781] dark:text-[#8696a0]">
                  {sentiment.summary}
                </p>
              </div>
            )}

            {summary && (
              <div className="mt-3 rounded-lg bg-[#00a884]/10 p-2.5">
                <p className="text-xs font-semibold text-[#0a7a3d] dark:text-[#7fe0b6]">
                  AI summary
                </p>
                <p className="mt-1 text-xs text-[#111b21] dark:text-[#e9edef]">
                  {summary.summary}
                </p>
                {summary.bullets?.length > 0 && (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-[#667781] dark:text-[#8696a0]">
                    {summary.bullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {lead && (
              <div className="mt-3 rounded-lg border border-[#e9edef] p-2.5 dark:border-[#2a3942]">
                <p className="text-xs font-semibold">Extracted lead</p>
                <dl className="mt-1 space-y-0.5">
                  {Object.entries(lead)
                    .filter(([, v]) => v !== null && v !== "")
                    .map(([k, v]) => (
                      <div key={k} className="flex gap-2 text-xs">
                        <dt className="capitalize text-[#667781] dark:text-[#8696a0]">
                          {k}
                        </dt>
                        <dd className="ml-auto truncate font-medium">
                          {String(v)}
                        </dd>
                      </div>
                    ))}
                </dl>
              </div>
            )}

            {route && (
              <div className="mt-3 rounded-lg border border-[#e9edef] p-2.5 dark:border-[#2a3942]">
                <p className="text-xs font-semibold">
                  Route to {route.agentName}
                  <span className="ml-1 font-normal text-[#8696a0]">
                    ({route.openConversationCount} open)
                  </span>
                </p>
                <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
                  {route.reasoning}
                </p>
                {route.source === "fallback" && (
                  <p className="mt-1 text-[10px] italic text-[#8696a0]">
                    Picked by load balance — AI was unavailable.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Notes */}
          <div className="p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#8696a0]">
              Internal notes
            </p>
            <div className="flex gap-1.5">
              <input
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void addNote();
                  }
                }}
                placeholder="Add a note…"
                className="flex-1 rounded-lg border border-[#e9edef] px-2.5 py-1.5 text-xs outline-none placeholder:text-[#8696a0] dark:border-[#2a3942] dark:bg-[#2a3942] dark:text-[#e9edef]"
              />
              <button
                type="button"
                onClick={() => void addNote()}
                disabled={!noteDraft.trim()}
                className="rounded-lg bg-[#00a884] px-2.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                Add
              </button>
            </div>
            {notes.length === 0 ? (
              <p className="mt-3 text-xs text-[#8696a0]">
                No notes yet. Notes are internal — the customer never sees them.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {notes.map((n) => (
                  <li
                    key={n.id}
                    className="rounded-lg bg-[#f0f2f5] p-2 text-xs dark:bg-[#202c33]"
                  >
                    <p className="text-[#111b21] dark:text-[#e9edef]">
                      {n.body}
                    </p>
                    <div className="mt-1 flex items-center gap-2 text-[10px] text-[#8696a0]">
                      <span>{n.authorName}</span>
                      <span>{fmtTime(n.createdAt)}</span>
                      <button
                        type="button"
                        onClick={() => void deleteNote(n.id)}
                        className="ml-auto text-red-500 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      )}

      {showFollowUp && selectedConvo && (
        <FollowUpComposer
          userRole={user.role}
          userName={user.name}
          contactId={selectedConvo.contact.id}
          conversationId={selectedConvo.id}
          contextLabel={selectedConvo.contact.name}
          onClose={() => setShowFollowUp(false)}
          onCreated={() => setShowFollowUp(false)}
        />
      )}

      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6"
          role="dialog"
          aria-label="Image preview"
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close"
            className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/10 text-2xl text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightbox}
            alt=""
            onClick={(e) => e.stopPropagation()}
            className="max-h-full max-w-full rounded-md object-contain"
          />
        </div>
      )}
    </div>
  );
}
