"use client";

import { startWhatsAppCall, useWhatsAppCallsEnabled } from "../lib/whatsappCallUi";
import { contactDisplayName, isUsernameOnly, phoneLabel } from "../lib/contactIdentity";
import { visibleMetaInboxChannels } from "../lib/metaPublicAvailability";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type SetStateAction } from "react";
import Link from "next/link";
import { MessageStatus, type AuthUserPublic } from "@nexaflow/shared";
import { api, ApiClientError, uploadInboxMedia, API_BASE, captureBrowserSession, browserSessionIsCurrent } from "../lib/api";
import { inboxMessageText, resolveSendKind, previewText } from "../lib/inboxFormat";
import { INBOX_ACTION_BUTTON } from "../lib/inboxStyles";
import { renderQuickReply } from "../lib/quickReplyVariables";
import { useInbox } from "../hooks/useInbox";
import { platformAppHref } from "../lib/platformOrigins";
import { FollowUpComposer } from "./FollowUpComposer";
import { TaskComposer } from "./crm/TaskComposer";
import { BrowserPushSettings } from "./BrowserPushSettings";
import { useInboxDesktopAlerts } from "../hooks/useInboxDesktopAlerts";
import { InboxAssignment } from "./InboxAssignment";
import { InboxAudioRecorder } from "./InboxAudioRecorder";
import { InboxCustomerActivity } from "./InboxCustomerActivity";
import { InboxEmojiPicker } from "./InboxEmojiPicker";
import { InboxTemplatePicker } from "./InboxTemplatePicker";
import { InboxPaymentRequest } from "./InboxPaymentRequest";
import { InboxCommercePicker } from "./InboxCommercePicker";
import { refreshHeaderInbox } from "./HeaderAccountActions";
import { usePortalAppearance } from "./PortalAppearance";
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  CalendarClock,
  Check,
  CheckCheck,
  ClipboardList,
  Clock3,
  FileText,
  Info,
  Mail,
  MapPin,
  MessageCircle,
  Moon,
  Paperclip,
  PenLine,
  RefreshCw,
  Reply,
  Search,
  SlidersHorizontal,
  ChevronDown,
  Send,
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
  pendingSince?: string | null;
  lastMessageAt: string | null;
  lastInboundAt?: string | null;
  labels: string[];
  unreadCount?: number;
  channel?: "WHATSAPP" | "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" | "TELEGRAM";
  contact: { id: string; name: string; phoneNumber: string; whatsappUsername?: string | null; whatsappBlockedAt?: string | null };
  agent: { id: string; name: string } | null;
  messages: Array<{
    id: string;
    content: string;
    direction: "INBOUND" | "OUTBOUND";
    createdAt: string;
    mediaType?: string | null;
    status?: MessageStatus | null;
  }>;
}

export interface InboxNumberOption {
  id: string;
  label: string | null;
  displayPhoneNumber: string | null;
  isPrimary: boolean;
  status: "ACTIVE" | "DISABLED";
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
  status?: MessageStatus | null;
  aiGenerated?: boolean;
  inboxHumanReply?: boolean | null;
  sentFromApp?: boolean;
  failureReason?: string | null;
  mediaUrl?: string | null;
  mediaType?: string | null;
  reactions?: { emoji: string; from: string }[] | null;
  replyTo?: ReplyToSnippet | null;
}

interface ConvoDetail {
  id: string;
  channel?: ConvoListItem["channel"];
  signatureRequired?: boolean;
  isActive?: boolean;
  lastInboundAt?: string | null;
  chatbotPaused?: boolean;
  chatbotPausedUntil?: string | null;
  pendingSince?: string | null;
  labels?: string[];
  contact: { id: string; name: string; phoneNumber: string; whatsappUsername?: string | null; whatsappBlockedAt?: string | null };
  agent: { id: string; name: string } | null;
  messages: ThreadMessage[];
  olderMessagesCursor?: string | null;
}

interface FormItem {
  id: string;
  name: string;
}

type QuickReplyStep = {
  type: string;
  text?: string;
  caption?: string;
  header?: string;
  footer?: string;
  name?: string;
  address?: string;
  buttons?: string[];
  rows?: Array<{ title: string }>;
};

interface QuickReply {
  id: string;
  shortcut: string;
  title: string;
  body: string;
  additionalMessages?: string[];
  steps?: QuickReplyStep[] | null;
  mode?: "EDIT" | "SEND";
}

type InboxSelection = { id: string; unread: boolean };
type QuickReplySequence = {
  selection: InboxSelection;
  title: string;
  messages: string[];
  next: number;
  failure?: { message: string; checkRequired: boolean };
};

const QUICK_REPLY_COMMAND = /^\/[a-z0-9_-]*$/i;
const MAX_TEXT_MESSAGE_LENGTH = 4096;
const WHATSAPP_WINDOW_MS = 24 * 60 * 60 * 1000;

const deliveryIndicators = {
  [MessageStatus.PENDING]: { label: "Pending", icon: Clock3, className: "" },
  [MessageStatus.SENT]: { label: "Sent", icon: Check, className: "" },
  [MessageStatus.DELIVERED]: { label: "Delivered", icon: CheckCheck, className: "" },
  [MessageStatus.READ]: { label: "Read", icon: CheckCheck, className: "text-[#187994] dark:text-[#53bdeb]" },
  [MessageStatus.FAILED]: { label: "Failed to deliver", icon: AlertCircle, className: "font-medium text-red-700 dark:text-red-300" },
};

function DeliveryIndicator({ status, unconfirmed = false }: { status?: MessageStatus | null; unconfirmed?: boolean }) {
  const indicator = status && deliveryIndicators[status];
  if (!indicator) return null;
  const { label: originalLabel, icon: Icon, className } = indicator;
  const label = status === MessageStatus.FAILED && unconfirmed ? "Delivery unconfirmed" : originalLabel;
  return (
    <span role="img" aria-label={label} title={label} className={`inline-flex items-center gap-0.5 ${className}`}>
      <Icon aria-hidden="true" className="h-3 w-3" />
      {status === MessageStatus.FAILED && (unconfirmed ? "Unconfirmed" : "Failed")}
    </span>
  );
}

function formatWindowRemaining(remainingMs: number) {
  const minutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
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

// Quick reactions offered on a message (WhatsApp's default reaction row).
const REACT_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

const ASSIGNMENT_FILTERS = [
  {
    value: "all",
    label: "All",
  },
  {
    value: "mine",
    label: "Mine",
  },
  {
    value: "unassigned",
    label: "Unassigned",
  },
  {
    value: "assigned",
    label: "Assigned",
  },
] as const;
const STATUS_FILTERS = [
  { value: "all", label: "All statuses" },
  { value: "open", label: "Open" },
  { value: "pending", label: "Pending" },
  { value: "done", label: "Done" },
] as const;
const BOT_STATUS_FILTERS = [
  { value: "all", label: "Any bot status", description: "Choose a bot state to filter the accessible chats. Pauses from operators and team handoffs share the saved pause state." },
  { value: "active", label: "Bot active", description: "Bot active shows unpaused running or waiting visual flows. AI-only configuration and historical AI replies are excluded." },
  { value: "running", label: "Running visual flow", description: "Unpaused chats with a visual flow saved as running. This is not a provider delivery confirmation." },
  { value: "waiting", label: "Waiting visual flow", description: "Unpaused chats with a visual flow waiting for a reply or a delayed step." },
  { value: "paused", label: "Bot paused", description: "Chats with a current bot pause, including operator pauses and automatic team handoffs. Expired timed pauses are excluded." },
  { value: "timed_pause", label: "Timed pause", description: "Chats whose bot pause has a future end time. Expired pauses are excluded." },
  { value: "paused_until_resumed", label: "Paused until resumed", description: "Chats whose bot is paused without an end time, including team handoffs. An operator must explicitly resume it." },
] as const;
type BotStatus = (typeof BOT_STATUS_FILTERS)[number]["value"];
type Assignment = (typeof ASSIGNMENT_FILTERS)[number]["value"];
type ChatStatus = (typeof STATUS_FILTERS)[number]["value"];
type InboxCounts = Record<Assignment | "unread", number>;
const INBOX_COUNT_FIELDS = ["mine", "unassigned", "all", "assigned", "unread"] as const;

const INBOX_TOOL_BUTTON = "nx-workspace-button h-8 w-8 !px-0 dark:border-[#445761] dark:bg-[#202c33] dark:text-[#e9edef] dark:hover:bg-[#2a3942]";
const INBOX_HEADER_TOOL_BUTTON = "nx-workspace-button !size-11 !min-h-10 !min-w-11 shrink-0 !px-0";
const INBOX_TABS = "grid grid-cols-4 gap-1";
const INBOX_FILTER = "min-h-9 min-w-0 rounded-xl px-1.5 py-1 text-center text-xs font-semibold leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-current";
const INBOX_TAB = `${INBOX_FILTER} !min-h-11 border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)] aria-pressed:text-[var(--ag-green-strong)]`;
const INBOX_SCOPE_FIELD = "nx-workspace-field !min-h-11 md:!min-h-10 w-full truncate text-sm";

function InboxAssigneeFilter({ selected, onChange }: { selected: string; onChange: (id: string) => void }) {
  const [members, setMembers] = useState<{ id: string; name: string }[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void api.get<{ members: { id: string; name: string; status: string }[] }>("/api/v1/teams/members", { signal: controller.signal })
      .then(({ members }) => {
        if (controller.signal.aborted) return;
        setMembers(members.filter(member => member.status === "ACTIVE"));
        setState("ready");
      })
      .catch(() => { if (!controller.signal.aborted) setState("error"); });
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className="space-y-1">
      <label className="grid gap-1 text-xs font-semibold text-[var(--nx-muted)]">
        Assigned to
        <select value={selected} onChange={event => onChange(event.target.value)} disabled={state !== "ready" || members.length === 0} className={INBOX_SCOPE_FIELD}>
          <option value="">{state === "loading" ? "Loading team members…" : "Any team member"}</option>
          {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
      </label>
      {state === "error" && <div className="flex items-center justify-between gap-2 text-xs text-[var(--nx-muted)]">
        <span role="status">Could not load team members.</span>
        <button type="button" className="nx-workspace-button min-h-10" onClick={() => { setState("loading"); setAttempt(current => current + 1); }}>Retry team members</button>
      </div>}
      {state === "ready" && members.length === 0 && <p className="text-xs text-[var(--nx-muted)]">No active team members to filter by.</p>}
    </div>
  );
}

function InboxError({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800 dark:border-rose-400/30 dark:bg-rose-950 dark:text-rose-200">
      <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
      <p role="alert" className="min-w-0 flex-1 break-words">{message}</p>
      <button type="button" aria-label="Dismiss error" onClick={onDismiss} className="grid size-11 shrink-0 place-items-center rounded-xl hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-current dark:hover:bg-rose-900">
        <X aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}

function InboxCount({ count }: { count: number }) {
  return (
    <span aria-hidden="true" className="min-w-5 shrink-0 rounded-full bg-black/5 px-1 text-center text-[10px] tabular-nums dark:bg-white/10">
      {count > 999 ? "999+" : count.toLocaleString()}
    </span>
  );
}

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

const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: "always", style: "short" });

function fmtListTime(iso: string, now: number): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return "";
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000));
  if (!minutes) return "Just now";
  if (minutes < 60) return relativeTime.format(-minutes, "minute");
  if (minutes < 1440) return relativeTime.format(-Math.floor(minutes / 60), "hour");
  return fmtDay(iso);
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

const CHANNEL_LABEL: Record<string, string> = {
  WHATSAPP: "WA",
  INSTAGRAM: "IG",
  FACEBOOK: "FB",
  WEBCHAT: "WEB",
};

export type InboxChannelFilter = "ALL" | "WHATSAPP" | "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" | "TELEGRAM";
const INBOX_CHANNELS: ReadonlyArray<{ value: InboxChannelFilter; label: string }> = [
  { value: "ALL", label: "All channels" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "INSTAGRAM", label: "Instagram" },
  { value: "FACEBOOK", label: "Messenger" },
  { value: "WEBCHAT", label: "Website chat" },
  { value: "TELEGRAM", label: "Telegram" },
];
const EMPTY_INBOX_TEXT: Record<InboxChannelFilter, string> = {
  ALL: "No conversations yet. Incoming messages from your channels will appear here.",
  WHATSAPP: "No WhatsApp chats yet. Incoming WhatsApp messages will appear here.",
  INSTAGRAM: "No Instagram chats yet. Incoming Instagram DMs will appear here.",
  FACEBOOK: "No Messenger chats yet. Incoming Messenger messages will appear here.",
  WEBCHAT: "No website chats yet. Incoming website chat messages will appear here.",
  TELEGRAM: "No Telegram chats yet. Messages received by your connected bot will appear here.",
};

export function WhatsAppInbox({
  user,
  agentPortal,
  numberId,
  numberOptions,
  onNumberChange,
  channelFilter = "ALL",
  onChannelChange,
  availableChannels = ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT"],
  sendingChannels = availableChannels,
  callHistoryFilters = false,
}: {
  user: AuthUserPublic;
  agentPortal: boolean;
  numberId?: string;
  numberOptions: InboxNumberOption[];
  onNumberChange: (numberId: string) => void;
  channelFilter?: InboxChannelFilter;
  onChannelChange?: (channel: InboxChannelFilter) => void;
  availableChannels?: ReadonlyArray<Exclude<InboxChannelFilter, "ALL">>;
  sendingChannels?: ReadonlyArray<Exclude<InboxChannelFilter, "ALL">>;
  callHistoryFilters?: boolean;
}) {
  const { dark, setPreference } = usePortalAppearance();
  const [assignment, setAssignment] = useState<Assignment>("all");
  const [assignedAgentId, setAssignedAgentId] = useState("");
  const [statusFilter, setStatusFilter] = useState<ChatStatus>("all");
  const [search, setSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [showListFilters, setShowListFilters] = useState(false);
  const listFiltersId = useId();
  const listFiltersButton = useRef<HTMLButtonElement>(null);
  const [callsOnly, setCallsOnly] = useState(false);
  const [missedCallsOnly, setMissedCallsOnly] = useState(false);
  const [fromAdsOnly, setFromAdsOnly] = useState(false);
  const [botStatus, setBotStatus] = useState<BotStatus>("all");
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchQuery(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const searchWaiting = search.trim() !== searchQuery;
  const [markingInboxRead, setMarkingInboxRead] = useState(false);
  const [markingUnread, setMarkingUnread] = useState(false);
  const [readNotice, setReadNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [selection, setSelection] = useState<InboxSelection | null>(null);
  const effectiveChannel = numberId ? "WHATSAPP" : channelFilter;
  const visibleChannelChoices = visibleMetaInboxChannels(availableChannels, effectiveChannel);
  const whatsAppScope = availableChannels.includes("WHATSAPP") && (effectiveChannel === "ALL" || effectiveChannel === "WHATSAPP");
  const lastTypingPing = useRef<{ id: string; at: number } | null>(null);
  const selectedId = selection?.id ?? null;
  const currentConversationId = useRef(selectedId);
  const currentSelection = useRef(selection);
  useLayoutEffect(() => {
    currentConversationId.current = selectedId;
    currentSelection.current = selection;
    return () => {
      currentConversationId.current = null;
      currentSelection.current = null;
    };
  }, [selectedId, selection]);

  const [loadedThread, setThread] = useState<ConvoDetail | null>(null);
  const thread = loadedThread?.id === selectedId ? loadedThread : null;
  const [threadLoading, setThreadLoading] = useState(false);
  const [history, setHistory] = useState<{
    selection: InboxSelection;
    messages: ThreadMessage[];
    cursor: string | null;
  } | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const historyRequest = useRef<AbortController | null>(null);
  const historyAnchor = useRef<{ height: number; top: number } | null>(null);
  const [windowNow, setWindowNow] = useState(() => Date.now());
  const [draftState, setDraftState] = useState<{ selection: InboxSelection | null; text: string } | null>(null);
  const draft = draftState?.selection === selection ? draftState.text : "";
  const setDraft = useCallback((change: SetStateAction<string>) => {
    if (currentSelection.current !== selection) return;
    setDraftState((previous) => {
      const current = previous?.selection === selection ? previous.text : "";
      const text = typeof change === "function" ? change(current) : change;
      return previous?.selection === selection && current === text ? previous : { selection, text };
    });
  }, [selection]);
  const [quickReplyPickerId, setQuickReplyPickerId] = useState<string | null>(null);
  const [quickReplyResults, setQuickReplyResults] = useState<{ conversationId: string; items: QuickReply[] } | null>(null);
  const [quickReplyError, setQuickReplyError] = useState<string | null>(null);
  const [quickReplySearch, setQuickReplySearch] = useState("");
  const [sequence, setSequence] = useState<QuickReplySequence | null>(null);
  const [quickReplyReview, setQuickReplyReview] = useState<{ selection: InboxSelection; reply: QuickReply } | null>(null);
  const [sendingQuickReply, setSendingQuickReply] = useState(false);
  const quickReplySendLock = useRef(false);
  const quickReplyList = useRef<HTMLUListElement>(null);
  const sequencePanel = useRef<HTMLElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const [sending, setSending] = useState(false);
  const [audioDraftSelection, setAudioDraftSelection] = useState<InboxSelection | null>(null);
  const audioPending = audioDraftSelection !== null && audioDraftSelection === selection;
  const onAudioPendingChange = useCallback((pending: boolean) => {
    setAudioDraftSelection(pending ? selection : null);
  }, [selection]);
  const sendingText = useRef(false);
  const [uploading, setUploading] = useState(false);
  const uploadInFlight = useRef(false);
  const [pendingLocation, setPendingLocation] = useState<InboxSelection | null>(null);
  const gettingLocation = useRef<InboxSelection | null>(null);
  const sendingLocation = pendingLocation !== null && pendingLocation === selection;
  const [attachErr, setAttachErr] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const signaturePreferenceKey = `nx-inbox-signature:v1:${user.tenantId ?? ""}:${user.id}`;
  const [signaturePreference, setSignaturePreference] = useState<{ key: string; enabled: boolean } | null>(null);
  useEffect(() => {
    let enabled = false;
    try { enabled = localStorage.getItem(signaturePreferenceKey) === "true"; } catch { /* Storage is optional. */ }
    setSignaturePreference({ key: signaturePreferenceKey, enabled });
  }, [signaturePreferenceKey]);
  const [reactTarget, setReactTarget] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ThreadMessage | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const aiRequest = useRef<AbortController | null>(null);
  const [aiResult, setAiResult] = useState<{ selection: InboxSelection; text?: string; error?: string } | null>(null);
  const selectedAiResult = aiResult?.selection === selection ? aiResult : null;
  useEffect(() => {
    setSuggesting(false);
    setAiResult(null);
    return () => {
      aiRequest.current?.abort();
      aiRequest.current = null;
    };
  }, [selection, user.id, user.tenantId]);
  const [err, setErr] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Contact-details panel (the ported power tools). Keyed per-conversation so
  // switching threads never shows another contact's AI output.
  const [panelOpen, setPanelOpen] = useState(false);
  const detailsButtonRef = useRef<HTMLButtonElement>(null);
  const closeDetailsButtonRef = useRef<HTMLButtonElement>(null);
  const closeDetails = useCallback(() => {
    setPanelOpen(false);
    detailsButtonRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!panelOpen) return;
    closeDetailsButtonRef.current?.focus();
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) closeDetails();
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [panelOpen, closeDetails]);
  const [chatbotUpdateId, setChatbotUpdateId] = useState<string | null>(null);
  // Workspace switch: round-robin new chats to agents, or leave them unassigned.
  const canManageQuickReplies = !agentPortal && (user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD");
  const [autoAssign, setAutoAssign] = useState<boolean | null>(null);
  const [autoAssignSaving, setAutoAssignSaving] = useState(false);
  const [autoAssignError, setAutoAssignError] = useState<string | null>(null);
  const [showBrowserNotifications, setShowBrowserNotifications] = useState(false);
  const browserNotificationsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!canManageQuickReplies) return;
    const request = new AbortController();
    void api.get<{ autoAssign: boolean; canManageAutoAssign?: boolean }>("/api/v1/inbox-settings", { signal: request.signal })
      .then((r) => {
        if (!request.signal.aborted) setAutoAssign((r.canManageAutoAssign ?? user.role === "BUSINESS_ADMIN") ? r.autoAssign : null);
      })
      .catch(() => { if (!request.signal.aborted) setAutoAssign(null); });
    return () => request.abort();
  }, [canManageQuickReplies, user.id, user.role, user.tenantId]);
  async function flipAutoAssign() {
    if (autoAssign === null || autoAssignSaving) return;
    const next = !autoAssign;
    setAutoAssignSaving(true);
    setAutoAssignError(null);
    setAutoAssign(next);
    try {
      await api.put("/api/v1/inbox-settings", { autoAssign: next });
    } catch (cause) {
      setAutoAssign(!next);
      setAutoAssignError(cause instanceof Error ? cause.message : "Could not change auto-assign.");
    } finally {
      setAutoAssignSaving(false);
    }
  }
  const [sentiment, setSentiment] = useState<Sentiment | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [lead, setLead] = useState<LeadFields | null>(null);
  const [route, setRoute] = useState<AgentRouteSuggestion | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteDraft, setNoteDraft] = useState("");
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [formPickerId, setFormPickerId] = useState<string | null>(null);
  const [forms, setForms] = useState<FormItem[] | null>(null);
  const [sendingFormId, setSendingFormId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState<string | null>(null);
  const showNumberPicker = whatsAppScope && numberOptions.length > 0;
  const scopeChangeBlocked = sending || uploading || sendingQuickReply || Boolean(sendingFormId) || sendingLocation;
  const selectedNumber = numberOptions.find(number => number.id === numberId);
  const secondaryFilterLabels = [
    effectiveChannel !== "ALL" ? INBOX_CHANNELS.find(item => item.value === effectiveChannel)?.label : null,
    numberId ? `Number: ${selectedNumber ? [selectedNumber.label, selectedNumber.displayPhoneNumber].filter(Boolean).join(" · ") || (selectedNumber.isPrimary ? "Primary number" : "Selected number") : "Unavailable number"}${selectedNumber?.status === "DISABLED" ? " (disabled)" : ""}` : null,
    callsOnly ? "Calls" : null,
    missedCallsOnly ? "Missed calls" : null,
    fromAdsOnly ? "From ads" : null,
    botStatus !== "all" ? BOT_STATUS_FILTERS.find(item => item.value === botStatus)?.label : null,
  ].filter((label): label is string => Boolean(label));


  function mayChangeScope() {
    if (scopeChangeBlocked) return false;
    return !(draft.trim() || audioPending) || window.confirm("Switch the inbox view and discard your unsent reply or recording?");
  }

  const inboxEndpoint = useMemo(() => {
    const params = new URLSearchParams({ limit: "50" });
    if (user.role === "AGENT") params.set("assignedToMe", "true");
    else if (assignment !== "all") params.set("assignment", assignment);
    if (assignment === "assigned" && assignedAgentId) params.set("assignedAgentId", assignedAgentId);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (unreadOnly) params.set("unreadOnly", "true");
    if (searchQuery) params.set("search", searchQuery);
    if (callsOnly) params.set("callsOnly", "true");
    if (missedCallsOnly) params.set("missedCallsOnly", "true");
    if (fromAdsOnly) params.set("fromAdsOnly", "true");
    if (botStatus !== "all") params.set("botStatus", botStatus);
    if (effectiveChannel !== "ALL") params.set("channel", effectiveChannel);
    if (numberId) {
      params.set("wabaNumberId", numberId);
      params.set("includePrimaryFallback", "true");
    }
    return `/api/v1/conversations?${params.toString()}`;
  }, [user.role, assignment, assignedAgentId, numberId, statusFilter, unreadOnly, effectiveChannel, searchQuery, callsOnly, missedCallsOnly, fromAdsOnly, botStatus]);

  const {
    data: convos,
    loading: listLoading,
    error: listError,
    refresh,
    realtimeConnected,
    sessionChanged: inboxSessionChanged,
  } = useInbox<ConvoListItem>({
    endpoint: inboxEndpoint,
    enabled: true,
    scopeKey: `${user.tenantId}:${user.id}`,
  });
  const currentRefresh = useRef(refresh);
  useEffect(() => { currentRefresh.current = refresh; }, [refresh]);

  const countQuery = new URLSearchParams({ inbox: "1" });
  if (numberId) countQuery.set("wabaNumberId", numberId);
  else if (effectiveChannel === "ALL") countQuery.set("channels", "all");
  const countNoun = effectiveChannel === "ALL" ? "chats" : "WhatsApp chats";
  const countsEndpoint = `/api/v1/conversations/counts?${countQuery}`;
  const countsScope = `${user.tenantId}:${user.id}:${countsEndpoint}`;
  const countDescriptionId = useId();
  const [loadedCounts, setLoadedCounts] = useState<{ scope: string; counts: InboxCounts } | null>(null);
  const inboxCounts = whatsAppScope && !listError && loadedCounts?.scope === countsScope ? loadedCounts.counts : undefined;
  const unreadChats = inboxCounts?.unread ?? 0;
  useInboxDesktopAlerts(user, countsScope, inboxCounts?.unread);
  const [listNow, setListNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setListNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!unreadChats) return;
    const originalTitle = document.title;
    const count = unreadChats > 999 ? "999+" : unreadChats.toLocaleString();
    const title = `(${count}) ${originalTitle}`;
    document.title = title;
    return () => { if (document.title === title) document.title = originalTitle; };
  }, [unreadChats]);
  useEffect(() => {
    if (!user.tenantId || listLoading || listError || !whatsAppScope) return;
    const request = new AbortController();
    void api.get<InboxCounts>(countsEndpoint, { signal: request.signal })
      .then((counts) => {
        if (request.signal.aborted) return;
        if (counts && INBOX_COUNT_FIELDS.every((key) => {
          const count = counts[key];
          return Number.isSafeInteger(count) && count >= 0;
        })) {
          setLoadedCounts({ scope: countsScope, counts });
        } else {
          setLoadedCounts(null);
        }
      })
      .catch(() => { if (!request.signal.aborted) setLoadedCounts(null); });
    return () => request.abort();
  }, [convos, countsEndpoint, countsScope, listError, listLoading, user.tenantId, whatsAppScope]);

  async function markInboxRead() {
    const scope = numberId ? "on this WhatsApp number" : "across your inbox";
    if (!window.confirm(`Mark all unread chats ${scope} as read for your team?`)) return;
    setMarkingInboxRead(true);
    setReadNotice(null);
    try {
      const { markedRead } = await api.post<{ markedRead: number }>("/api/v1/conversations/read-all", numberId ? { wabaNumberId: numberId } : {});
      refreshHeaderInbox();
      setReadNotice({ text: markedRead ? `Marked ${markedRead} ${markedRead === 1 ? "message" : "messages"} as read.` : "No unread chats in this inbox.", error: false });
      await currentRefresh.current();
    } catch (error) {
      setReadNotice({ text: error instanceof Error ? error.message : "Unable to mark chats as read.", error: true });
    } finally {
      setMarkingInboxRead(false);
    }
  }

  async function markChatUnread() {
    if (!selection || markingUnread) return;
    if (draft.trim() && !window.confirm("Mark this chat as unread and discard your unsent reply?")) return;
    setMarkingUnread(true);
    setReadNotice(null);
    setErr(null);
    try {
      await api.post(`/api/v1/conversations/${selection.id}/unread`);
      refreshHeaderInbox();
      if (currentConversationId.current === selection.id) setPanelOpen(false);
      setSelection((current) => current === selection ? null : current);
      setReadNotice({ text: "Chat marked as unread.", error: false });
      await currentRefresh.current();
    } catch (error) {
      if (currentConversationId.current === selection.id) {
        setErr(error instanceof Error ? error.message : "Unable to mark chat as unread.");
      }
    } finally {
      setMarkingUnread(false);
    }
  }

  // Deep link: /dashboard/inbox?contact=<id> opens that customer's latest chat
  // once the list has loaded (used by "Open chat" on a deal); ?conversation=<id>
  // opens that chat (used by AI hand-off alerts).
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current) return;
    const query = new URLSearchParams(window.location.search);
    const contactId = query.get("contact");
    const conversationId = query.get("conversation");
    if (!contactId && !conversationId) { deepLinked.current = true; return; }
    if (!conversationId && convos.length === 0) return;
    const match = conversationId ? convos.find((c) => c.id === conversationId) : convos.find((c) => c.contact.id === contactId);
    deepLinked.current = true;
    if (match) setSelection({ id: match.id, unread: (match.unreadCount ?? 0) > 0 });
    else if (conversationId && /^[a-zA-Z0-9_-]{1,64}$/.test(conversationId)) setSelection({ id: conversationId, unread: true });
  }, [convos]);

  const filtered = useMemo(() => {
    return convos.filter((c) => !unreadOnly || (c.unreadCount ?? 0) > 0);
  }, [convos, unreadOnly]);
  const quickRepliesQuery = new URLSearchParams({ from: "inbox" });
  if (numberId) quickRepliesQuery.set("number", numberId);

  const loadThread = useCallback(async (id: string, signal?: AbortSignal, background = false) => {
    if (currentConversationId.current !== id) return false;
    if (!background) {
      setThreadLoading(true);
      setErr(null);
    }
    try {
      const detail = await api.get<ConvoDetail>(`/api/v1/conversations/${id}`, { signal });
      if (signal?.aborted || currentConversationId.current !== id) return false;
      const activeSelection = currentSelection.current;
      setThread(detail);
      setHistory((previous) => {
        if (!previous || previous.selection !== activeSelection) return previous;
        const known = new Set(previous.messages.map(({ id: messageId }) => messageId));
        const additions = detail.messages.filter(({ id: messageId }) => !known.has(messageId));
        return additions.length ? { ...previous, messages: [...previous.messages, ...additions] } : previous;
      });
      return true;
    } catch (e) {
      const lostAccess = e instanceof ApiClientError && [401, 403, 404].includes(e.status);
      if (!signal?.aborted && currentConversationId.current === id && (!background || lostAccess)) {
        setErr(e instanceof Error ? e.message : "Failed to load conversation.");
        setThread(null);
        setHistory(null);
        historyRequest.current?.abort();
      }
      return false;
    } finally {
      if (!background && !signal?.aborted && currentConversationId.current === id) setThreadLoading(false);
    }
  }, []);

  async function loadOlderMessages() {
    if (!selection || selectedThread?.id !== selection.id || !olderCursor || historyRequest.current) return;
    const controller = new AbortController();
    historyRequest.current = controller;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const page = await api.get<{ messages: ThreadMessage[]; olderMessagesCursor: string | null }>(
        `/api/v1/conversations/${encodeURIComponent(selection.id)}/messages?${new URLSearchParams({ before: olderCursor })}`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted || currentSelection.current !== selection) return;
      const element = scrollRef.current;
      if (element) historyAnchor.current = { height: element.scrollHeight, top: element.scrollTop };
      setHistory((previous) => ({
        selection,
        messages: [...page.messages, ...(previous?.selection === selection ? previous.messages : selectedThread.messages)],
        cursor: page.olderMessagesCursor,
      }));
    } catch (error) {
      if (controller.signal.aborted || currentSelection.current !== selection) return;
      if (error instanceof ApiClientError && [401, 403, 404].includes(error.status)) {
        setHistory(null);
        setThread(null);
        setErr(error.message);
      } else {
        setHistoryError("Could not load older messages. Try again.");
      }
    } finally {
      if (historyRequest.current === controller) {
        historyRequest.current = null;
        setHistoryLoading(false);
      }
    }
  }

  const loadNotes = useCallback(async (id: string, background = false) => {
    // A slow answer for the previous chat must not show under this one.
    try {
      const loaded = await api.get<Note[]>(`/api/v1/conversations/${id}/notes`);
      if (currentConversationId.current === id) setNotes(loaded);
    } catch {
      if (!background && currentConversationId.current === id) setNotes([]);
    }
  }, []);

  async function toggleChatbotPause(event: MouseEvent<HTMLButtonElement>) {
    const { conversationId, pauseAction } = event.currentTarget.dataset;
    if (!conversationId || currentConversationId.current !== conversationId) return;
    const paused = pauseAction !== "resume";
    const forMinutes = pauseAction === "pause-2h" ? 120 : undefined;
    setChatbotUpdateId(conversationId);
    try {
      const data = await api.patch<{ id: string; chatbotPaused: boolean; chatbotPausedUntil: string | null }>(
        `/api/v1/conversations/${conversationId}/chatbot-pause`, { paused, ...(forMinutes ? { forMinutes } : {}) },
      );
      setThread((current) => current?.id === data.id
        ? { ...current, chatbotPaused: data.chatbotPaused, chatbotPausedUntil: data.chatbotPausedUntil }
        : current);
    } catch (cause) {
      if (currentConversationId.current === conversationId) {
        setErr(cause instanceof Error ? cause.message : "Could not update chatbot status.");
      }
    } finally {
      setChatbotUpdateId((current) => current === conversationId ? null : current);
    }
  }

  const [dealNotice, setDealNotice] = useState<{ conversationId: string; text: string; dealId?: string } | null>(null);
  const [taskFor, setTaskFor] = useState<{ conversationId: string; name: string } | null>(null);
  const [taskNotice, setTaskNotice] = useState<{ conversationId: string; id: string; text: string } | null>(null);
  async function createDealFromChat(conversationId: string, contact: { id: string; name: string }) {
    setChatbotUpdateId(conversationId);
    try {
      const deal = await api.post<{ id: string }>("/api/v1/deals", { title: contact.name || "New deal", contactId: contact.id });
      setDealNotice({ conversationId, text: "Deal created in your sales pipeline.", dealId: deal.id });
    } catch (cause) {
      setDealNotice({ conversationId, text: cause instanceof Error ? cause.message : "Could not create the deal." });
    } finally {
      setChatbotUpdateId((current) => current === conversationId ? null : current);
    }
  }

  async function togglePending(conversationId: string, pending: boolean) {
    setChatbotUpdateId(conversationId);
    try {
      await api.patch(`/api/v1/conversations/${conversationId}/pending`, { pending });
      const pendingSince = pending ? new Date().toISOString() : null;
      setThread((current) => current?.id === conversationId ? { ...current, pendingSince } : current);
      void refresh();
    } catch (cause) {
      if (currentConversationId.current === conversationId) {
        setErr(cause instanceof Error ? cause.message : "Could not update the chat status.");
      }
    } finally {
      setChatbotUpdateId((current) => current === conversationId ? null : current);
    }
  }

  const callsEnabled = useWhatsAppCallsEnabled();

  async function askForPhone(conversationId: string) {
    const body = "Could you share your phone number so we can help you faster?";
    if (!window.confirm(`Send this message with a "Share phone number" button?\n\n${body}`)) return;
    setChatbotUpdateId(conversationId);
    try {
      await api.post(`/api/v1/conversations/${conversationId}/phone-request`, { body });
      if (currentConversationId.current === conversationId) await loadThread(conversationId);
      void refresh();
    } catch (cause) {
      if (currentConversationId.current === conversationId) setErr(cause instanceof Error ? cause.message : "Could not ask for the phone number.");
    } finally {
      setChatbotUpdateId((current) => current === conversationId ? null : current);
    }
  }

  async function toggleBlocked(conversationId: string, blocked: boolean) {
    if (blocked && !window.confirm("Block this customer on WhatsApp? Neither of you can message the other until you unblock them.")) return;
    setChatbotUpdateId(conversationId);
    try {
      await api.put(`/api/v1/conversations/${conversationId}/block`, { blocked });
      const whatsappBlockedAt = blocked ? new Date().toISOString() : null;
      setThread((current) => current?.id === conversationId ? { ...current, contact: { ...current.contact, whatsappBlockedAt } } : current);
    } catch (cause) {
      if (currentConversationId.current === conversationId) setErr(cause instanceof Error ? cause.message : "Could not change the block.");
    } finally {
      setChatbotUpdateId((current) => current === conversationId ? null : current);
    }
  }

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
    setHistory(null);
    setHistoryLoading(false);
    setHistoryError("");
    historyAnchor.current = null;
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
    setAttachErr(null);
    setQuickReplyPickerId(null);
    setQuickReplyReview(null);
    setSequence(null);
    setFormPickerId(null);
    setFormError(null);
    if (!selection) {
      setThread(null);
      setThreadLoading(false);
      return;
    }
    const { id, unread } = selection;
    const controller = new AbortController();
    const { signal } = controller;
    void loadNotes(id);
    void loadThread(id, signal).then(async (loaded) => {
      if (!loaded || !unread || signal.aborted) return;
      try {
        await api.post(`/api/v1/conversations/${id}/read`, undefined, { signal });
        if (!signal.aborted) {
          refreshHeaderInbox();
          void currentRefresh.current();
        }
      } catch {
        // Keep the unread badge when the read update fails.
      }
    });
    return () => {
      controller.abort();
      historyRequest.current?.abort();
      historyRequest.current = null;
    };
  }, [selection, loadThread, loadNotes, setDraft]);

  // The list re-fetches on socket events and polls when disconnected.
  useEffect(() => {
    const id = currentConversationId.current;
    if (!id) return;
    const controller = new AbortController();
    void loadThread(id, controller.signal, true);
    void loadNotes(id, true);
    return () => controller.abort();
  }, [convos, loadThread, loadNotes]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    const anchor = historyAnchor.current;
    historyAnchor.current = null;
    if (el && anchor) el.scrollTop = anchor.top + el.scrollHeight - anchor.height;
  }, [history]);

  // Jump to the latest message when opening a thread. Preserve scroll when
  // the operator is reading older messages and a refresh brings a new one.
  const previousThread = useRef<string | null>(null);
  const newestMessageId = thread?.messages.at(-1)?.id;
  useEffect(() => {
    const el = scrollRef.current;
    const threadChanged = previousThread.current !== selectedId;
    if (el && (threadChanged || el.scrollHeight - el.scrollTop - el.clientHeight < 140)) el.scrollTop = el.scrollHeight;
    if (newestMessageId) previousThread.current = selectedId;
  }, [newestMessageId, selectedId]);

  const selectedConvo = useMemo(
    () => convos.find((c) => c.id === selectedId) ?? (thread?.id === selectedId ? thread : null),
    [convos, selectedId, thread],
  );

  const selectedThread = thread;
  const threadReady = selectedThread !== null;
  const signatureRequired = selectedThread?.signatureRequired === true;
  const signatureEnabled = signatureRequired || (signaturePreference?.key === signaturePreferenceKey && signaturePreference.enabled);
  const selectedHistory = selectedThread && history?.selection === selection ? history : null;
  const olderCursor = selectedHistory ? selectedHistory.cursor : selectedThread?.olderMessagesCursor;
  const quickReplyContact = selectedThread?.contact ?? selectedConvo?.contact;
  const quickReplyContext = { contactName: quickReplyContact?.name, contactPhone: quickReplyContact?.phoneNumber, agentName: user.name };
  const isWhatsApp = (selectedThread?.channel ?? selectedConvo?.channel) === "WHATSAPP";
  const selectedChannel = selectedThread?.channel ?? selectedConvo?.channel;
  const isTelegram = selectedChannel === "TELEGRAM";
  const channelReadOnly = Boolean(selectedChannel && !sendingChannels.includes(selectedChannel as Exclude<InboxChannelFilter, "ALL">));
  const socialImageOnly = ["INSTAGRAM", "FACEBOOK"].includes(selectedThread?.channel ?? selectedConvo?.channel ?? "");

  function toggleSignature() {
    if (!threadReady || signatureRequired) return;
    const enabled = !signatureEnabled;
    setSignaturePreference({ key: signaturePreferenceKey, enabled });
    try { localStorage.setItem(signaturePreferenceKey, String(enabled)); } catch { /* Current session still works. */ }
  }

  function insertEmoji(emoji: string) {
    const input = composer.current;
    if (!input || !selection || currentSelection.current !== selection) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    setDraft((current) => `${current.slice(0, start)}${emoji}${current.slice(end)}`);
    requestAnimationFrame(() => {
      if (currentSelection.current !== selection || composer.current !== input) return;
      input.focus();
      input.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  }
  // Both APIs expose the conversation timestamp independently of the paginated
  // messages. The list can see a new inbound first during the polling fallback.
  const lastInboundAt = Math.max(
    Date.parse(selectedThread?.lastInboundAt ?? "") || 0,
    Date.parse(selectedConvo?.lastInboundAt ?? "") || 0,
  );
  const windowExpiresAt = isWhatsApp && lastInboundAt ? lastInboundAt + WHATSAPP_WINDOW_MS : null;
  const windowRemaining = windowExpiresAt === null ? null : windowExpiresAt - windowNow;
  const windowExpired = windowRemaining !== null && windowRemaining <= 0;
  const freeFormWindowExpired = useCallback(
    () => channelReadOnly || (windowExpiresAt !== null && Date.now() >= windowExpiresAt),
    [windowExpiresAt, channelReadOnly],
  );

  useEffect(() => {
    if (windowExpiresAt === null) return;
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const now = Date.now();
      setWindowNow(now);
      if (now < windowExpiresAt) timer = setTimeout(update, Math.min(30_000, windowExpiresAt - now));
    };
    update();
    return () => clearTimeout(timer);
  }, [windowExpiresAt]);

  const activeSequence = sequence?.selection === selection && selectedThread ? sequence : null;
  const activeQuickReplyReview = quickReplyReview?.selection === selection && !windowExpired ? quickReplyReview : null;
  const showQuickReplies = selectedId !== null && quickReplyPickerId === selectedId && !windowExpired && !activeSequence && !activeQuickReplyReview;
  const quickReplies = quickReplyResults?.conversationId === selectedId ? quickReplyResults.items : null;
  const shortcutQuery = QUICK_REPLY_COMMAND.test(draft.trim()) ? draft.trim().toLowerCase() : "";
  const quickReplyQuery = quickReplySearch.trim().toLowerCase();
  const matchingQuickReplies = quickReplies?.filter((reply) => shortcutQuery
    ? reply.shortcut.toLowerCase().startsWith(shortcutQuery)
    : [reply.shortcut, reply.title, reply.body, ...(reply.additionalMessages ?? [])].some((text) => text.toLowerCase().includes(quickReplyQuery))) ?? [];

  async function sendQuickReplyNow(reply: QuickReply, conversationId: string) {
    if (quickReplySendLock.current || currentConversationId.current !== conversationId || freeFormWindowExpired()) return;
    quickReplySendLock.current = true;
    setSendingQuickReply(true);
    setQuickReplyPickerId(null);
    setQuickReplyReview(null);
    if (QUICK_REPLY_COMMAND.test(draft.trim())) setDraft("");
    try {
      const r = await api.post<{ sent: number; total: number; error: string | null }>(`/api/v1/canned-replies/${reply.id}/send`, { conversationId });
      if (r.error && currentConversationId.current === conversationId) {
        setErr(`${reply.shortcut}: sent ${r.sent} of ${r.total} messages. ${r.error}`);
      }
    } catch (cause) {
      if (currentConversationId.current === conversationId) setErr(cause instanceof Error ? cause.message : "Could not send the quick reply.");
    } finally {
      quickReplySendLock.current = false;
      setSendingQuickReply(false);
      void loadThread(conversationId, undefined, true);
    }
  }

  function insertQuickReply(reply: QuickReply) {
    if (!selection || currentSelection.current !== selection || sendingText.current || freeFormWindowExpired()) return;
    if (reply.mode === "SEND") {
      void sendQuickReplyNow(reply, selection.id);
      return;
    }
    if (reply.steps?.some((step) => step.type !== "text")) {
      setQuickReplyPickerId(null);
      setQuickReplyReview({ selection, reply });
      return;
    }
    // Count this use for the Quick replies screen (sends are counted by the API).
    void api.post(`/api/v1/canned-replies/${reply.id}/used`, {}).catch(() => undefined);
    const savedTexts = reply.steps?.length ? reply.steps.map((step) => step.text ?? "") : [reply.body, ...(reply.additionalMessages ?? [])];
    if (savedTexts.length > 1) {
      const messages = savedTexts.map((text) => renderQuickReply(text, quickReplyContext));
      setSequence({ selection, title: reply.title, messages, next: 0 });
      if (shortcutQuery) setDraft("");
      setQuickReplyPickerId(null);
      return;
    }
    const body = renderQuickReply(savedTexts[0], quickReplyContext);
    setDraft((current) => current && !QUICK_REPLY_COMMAND.test(current.trim())
      ? `${current}\n${body}`
      : body);
    setQuickReplyPickerId(null);
    composer.current?.focus();
  }

  const sequenceOpen = activeSequence !== null;
  useEffect(() => {
    if (sequenceOpen) sequencePanel.current?.focus();
  }, [sequenceOpen]);

  useEffect(() => {
    if (!showQuickReplies || !selectedId) return;
    const controller = new AbortController();
    setQuickReplyResults(null);
    setQuickReplyError(null);
    void api.get<QuickReply[]>(`/api/v1/canned-replies?${new URLSearchParams({ conversationId: selectedId })}`, { signal: controller.signal }).then(
      (items) => {
        if (!controller.signal.aborted) setQuickReplyResults({ conversationId: selectedId, items });
      },
      (error) => {
        if (!controller.signal.aborted) {
          setQuickReplyError(error instanceof Error ? error.message : "Could not load quick replies.");
        }
      },
    );
    return () => controller.abort();
  }, [selectedId, showQuickReplies]);

  const showFormPicker = selectedId !== null && formPickerId === selectedId && isWhatsApp && !windowExpired;
  useEffect(() => {
    if (!showFormPicker) return;
    const controller = new AbortController();
    const { signal } = controller;
    setForms(null);
    setFormError(null);
    void api.get<FormItem[]>(`/api/v1/conversations/${selectedId}/published-forms`, { signal }).then(
      (items) => {
        if (!signal.aborted) setForms(items);
      },
      (error) => {
        if (!signal.aborted) {
          setFormError(error instanceof Error ? error.message : "Could not load forms.");
        }
      },
    );
    return () => controller.abort();
  }, [selectedId, showFormPicker]);

  const sendForm = useCallback(
    async (formId: string) => {
      if (!selectedId || !isWhatsApp || sendingFormId || freeFormWindowExpired()) return;
      setSendingFormId(formId);
      setFormError(null);
      try {
        await api.post(`/api/v1/conversations/${selectedId}/send-form`, { formId });
        if (currentConversationId.current === selectedId) setFormPickerId(null);
        await loadThread(selectedId);
        void refresh();
      } catch (e) {
        if (currentConversationId.current === selectedId) {
          setFormError(e instanceof Error ? e.message : "Could not send form.");
        }
      } finally {
        setSendingFormId(null);
      }
    },
    [selectedId, isWhatsApp, sendingFormId, freeFormWindowExpired, loadThread, refresh],
  );

  const sendText = useCallback(async (conversationId: string, body: string, replyToMessageId?: string, includeSignature?: boolean) => {
    if (sendingText.current || freeFormWindowExpired()) return null;
    if (body.length > MAX_TEXT_MESSAGE_LENGTH) {
      setErr(`Shorten the message to ${MAX_TEXT_MESSAGE_LENGTH} characters before sending.`);
      return null;
    }
    sendingText.current = true;
    setSending(true);
    setErr(null);
    try {
      await api.post(`/api/v1/conversations/${conversationId}/messages`, {
        body,
        ...(replyToMessageId ? { replyToMessageId } : {}),
        ...(includeSignature ? { includeSignature: true } : {}),
      });
      void loadThread(conversationId, undefined, true);
      void currentRefresh.current();
      return { ok: true } as const;
    } catch (e) {
      return { ok: false, error: e } as const;
    } finally {
      sendingText.current = false;
      setSending(false);
    }
  }, [freeFormWindowExpired, loadThread]);

  async function send() {
    const body = draft.trim();
    if (!selection || currentSelection.current !== selection || !body || activeSequence) return;
    const result = await sendText(selection.id, body, replyTo?.id, isWhatsApp && signatureEnabled);
    if (!result || currentSelection.current !== selection) return;
    if (result.ok) {
      setDraft((current) => current === draft ? "" : current);
      setReplyTo((current) => current === replyTo ? null : current);
    } else {
      setErr(result.error instanceof Error ? result.error.message : "Failed to send.");
    }
  }

  async function sendSequenceMessage() {
    if (!activeSequence || currentSelection.current !== activeSequence.selection || !selectedThread || activeSequence.failure?.checkRequired) return;
    const body = activeSequence.messages[activeSequence.next].trim();
    if (!body) return;
    const result = await sendText(activeSequence.selection.id, body);
    if (!result || currentSelection.current !== activeSequence.selection) return;
    setSequence((current) => {
      if (current !== activeSequence) return current;
      if (result.ok) {
        const next = current.next + 1;
        return next === current.messages.length ? null : { ...current, next, failure: undefined };
      }
      const error = result.error;
      // The route rejects a missing or unassigned conversation before sending.
      // Other errors may happen after the provider accepted the message.
      const confirmedRejection = error instanceof ApiClientError && error.code === "NOT_FOUND" &&
        error.status === 404 && error.message === "Conversation not found.";
      return {
        ...current,
        failure: {
          message: confirmedRejection ? error.message : "The send could not be confirmed.",
          checkRequired: !confirmedRejection,
        },
      };
    });
    if (!result.ok) void loadThread(activeSequence.selection.id, undefined, true);
  }

  // Upload media and send it to the conversation that selected it.
  const handleAttach = useCallback(
    async (file: File) => {
      if (!selection || currentSelection.current !== selection || activeSequence || uploadInFlight.current || freeFormWindowExpired()) return false;
      if (isTelegram) { setAttachErr("Telegram currently supports plain text only. No file was uploaded or sent."); return false; }
      const kind = resolveSendKind(file.type);
      if (socialImageOnly && kind !== "image") {
        setAttachErr("Instagram and Messenger replies support JPG/PNG image attachments only. This file was not uploaded or sent.");
        return false;
      }
      if (!kind) {
        setAttachErr(
          "Unsupported file type. Send a JPG/PNG image, MP4/3GP video, MP3/OGG/AAC/M4A/AMR audio, or PDF / Word / Excel / TXT document.",
        );
        return false;
      }
      uploadInFlight.current = true;
      setUploading(true);
      setAttachErr(null);
      try {
        const { url } = await uploadInboxMedia(file, kind);
        if (currentSelection.current !== selection || freeFormWindowExpired()) return false;
        // WhatsApp (and Meta) do NOT support a caption on audio. So for audio we
        // never consume the composer text as a caption — it would be stripped on
        // the wire and hidden in the thread (silent loss). Instead we send the
        // voice note alone and LEAVE the draft in the composer so the agent can
        // send it as a separate text message. Image/video/document keep captions.
        const caption = kind === "audio" ? "" : draft.trim();
        await api.post(`/api/v1/conversations/${selection.id}/reply`, {
          body: caption,
          mediaUrl: url,
          mediaType: kind,
          ...(replyTo ? { replyToMessageId: replyTo.id } : {}),
        });
        if (currentSelection.current === selection) {
          if (kind !== "audio") setDraft((current) => current === draft ? "" : current);
          setReplyTo((current) => current === replyTo ? null : current);
          void loadThread(selection.id, undefined, true);
        }
        void currentRefresh.current();
        return true;
      } catch (e) {
        if (currentSelection.current === selection) {
          setAttachErr(e instanceof Error ? e.message : "Failed to send attachment.");
        }
        return false;
      } finally {
        uploadInFlight.current = false;
        setUploading(false);
      }
    },
    [selection, activeSequence, draft, replyTo, freeFormWindowExpired, loadThread, setDraft, socialImageOnly, isTelegram],
  );

  // Share the agent's current location as a WhatsApp location pin.
  function sendLocation() {
    if (!selection || currentSelection.current !== selection || !threadReady || !isWhatsApp || gettingLocation.current === selection || freeFormWindowExpired()) return;
    if (!navigator.geolocation) {
      setAttachErr("Location isn't available in this browser.");
      return;
    }
    gettingLocation.current = selection;
    setPendingLocation(selection);
    setAttachErr(null);
    const finish = () => {
      if (gettingLocation.current !== selection) return;
      gettingLocation.current = null;
      setPendingLocation(null);
    };
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          if (currentSelection.current !== selection || freeFormWindowExpired()) return;
          await api.post(`/api/v1/conversations/${selection.id}/location`, {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
          if (currentSelection.current === selection) void loadThread(selection.id, undefined, true);
          void currentRefresh.current();
        } catch (e) {
          if (currentSelection.current === selection) {
            setAttachErr(e instanceof Error ? e.message : "Failed to send location.");
          }
        } finally {
          finish();
        }
      },
      (err) => {
        if (currentSelection.current === selection) {
          setAttachErr(err.code === 1
            ? "Allow location access for this site to send your current location."
            : "Could not get your current location. Check your device location settings and try again.");
        }
        finish();
      },
      { enableHighAccuracy: false, timeout: 10000 },
    );
  }

  // React to a message with an emoji (empty string removes the agent's reaction).
  const react = useCallback(
    async (event: MouseEvent<HTMLButtonElement>) => {
      const { messageId, emoji } = event.currentTarget.dataset;
      if (!selectedId || !messageId || emoji === undefined) return;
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
    if (!selection || currentSelection.current !== selection || !threadReady || aiRequest.current || freeFormWindowExpired()) return;
    const controller = new AbortController();
    aiRequest.current = controller;
    const session = captureBrowserSession();
    const stillCurrent = () => !controller.signal.aborted && aiRequest.current === controller && currentSelection.current === selection && browserSessionIsCurrent(session);
    setSuggesting(true);
    setAiResult(null);
    try {
      const list = await api.post<Array<{ id: string; text: string }>>(
        `/api/v1/conversations/${encodeURIComponent(selection.id)}/ai-reply-suggest`, undefined, { signal: controller.signal },
      );
      if (!stillCurrent()) return;
      const text = list?.[0]?.text?.trim();
      setAiResult(text ? { selection, text } : { selection, error: "AI did not return a reply. Try again." });
    } catch (error) {
      if (stillCurrent()) setAiResult({ selection, error: error instanceof ApiClientError ? error.message : "AI could not draft a reply. Try again." });
    } finally {
      if (aiRequest.current === controller) {
        aiRequest.current = null;
        if (currentSelection.current === selection) setSuggesting(false);
      }
    }
  }, [selection, threadReady, freeFormWindowExpired]);

  // Group thread messages by day for the sticky date chips.
  const recentMessages = selectedThread?.messages;
  const olderMessages = selectedHistory?.messages;
  const grouped = useMemo(() => {
    const out: Array<{ day: string; items: ThreadMessage[] }> = [];
    const messages = new Map([...(olderMessages ?? []), ...(recentMessages ?? [])].map((message) => [message.id, message]));
    for (const m of messages.values()) {
      const day = fmtDay(m.createdAt);
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(m);
      else out.push({ day, items: [m] });
    }
    return out;
  }, [olderMessages, recentMessages]);

  if (inboxSessionChanged) return <section role="alert" className="nx-surface m-4 space-y-3 p-5 text-sm">
    <h2 className="font-semibold">The browser account changed</h2>
    <p>Reopen Inbox to load this account’s conversations. Previous chats and drafts are hidden.</p>
    <button type="button" className="nx-workspace-button min-h-10" onClick={() => window.location.reload()}>Reload Inbox</button>
  </section>;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-white text-[#17372a] dark:bg-[#111b21] dark:text-[#e9edef]">
      {/* ---------------- Left pane: conversation list ---------------- */}
      <aside
        aria-label="Chat list"
        className={`min-h-0 w-full min-w-0 shrink-0 flex-col border-[#e3eae6] dark:border-[#2a3942] md:w-[min(360px,44%)] md:border-r ${
          selectedConvo ? "hidden md:flex" : "flex"
        }`}
      >
        <div className="nx-scroll max-h-[65%] min-h-0 shrink-0 overflow-y-auto overscroll-contain border-b border-[var(--nx-border)]" data-inbox-controls>
        {/* Keep daily conversation controls visible; disclose secondary filters. */}
        <div className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 py-1.5 dark:bg-[#202c33]" data-inbox-header>
          <div className="flex min-w-0 shrink-0 items-center gap-2">
            <h2 className="min-w-0 truncate text-sm font-semibold">Chats</h2>
            <span
              title={
                realtimeConnected ? "Realtime connected" : "Polling every 15s"
              }
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                realtimeConnected
                  ? "bg-[#e8f5ed] text-[rgb(18,98,72)] dark:bg-[#005c4b] dark:text-[rgb(217,253,211)]"
                  : "bg-[#edf1ef] text-[rgb(84,103,93)] dark:bg-[#2a3942] dark:text-[rgb(167,185,195)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  realtimeConnected ? "nx-inbox-live-dot bg-[rgb(11,133,96)] dark:bg-[rgb(110,231,183)]" : "bg-[#8da399]"
                }`}
              />
              {realtimeConnected ? "Live" : "Polling"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={listLoading}
              title="Refresh chats"
              aria-label="Refresh chats"
              className={INBOX_HEADER_TOOL_BUTTON}
            >
              <RefreshCw aria-hidden="true" className="h-4 w-4" />
            </button>
            <button ref={listFiltersButton} type="button" aria-expanded={showListFilters} aria-controls={listFiltersId}
              onClick={() => { setShowListFilters(open => !open); setShowBrowserNotifications(false); }}
              className="nx-workspace-button !min-h-10 gap-1.5 !px-2 text-xs aria-expanded:border-[var(--nx-control-selected-border)] aria-expanded:bg-[var(--nx-control-selected)]">
              <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
              <span>Filters</span>
              {secondaryFilterLabels.length > 0 && <span className="rounded-full bg-black/5 px-1 tabular-nums dark:bg-white/10">{secondaryFilterLabels.length}</span>}
              <ChevronDown aria-hidden="true" className={`size-3.5 shrink-0 ${showListFilters ? "rotate-180" : ""}`} />
            </button>
          </div>
        </div>
        {/* Search */}
        <div className="flex items-center gap-2 px-3 pb-2 pt-2" data-inbox-search-row>
          <div className="relative min-w-0 flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--nx-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              type="search"
              aria-label="Search chats"
              aria-describedby="inbox-search-help"
              placeholder="Search chats"
              maxLength={80}
              className={`${INBOX_SCOPE_FIELD} pl-8`}
            />
          </div>
          <button
            type="button"
            aria-pressed={unreadOnly}
            aria-describedby={inboxCounts ? `${countDescriptionId}-unread` : undefined}
            title={inboxCounts ? `${inboxCounts.unread.toLocaleString()} unread ${countNoun} across statuses` : undefined}
            onClick={() => setUnreadOnly((current) => !current)}
            className="nx-workspace-button min-h-10 shrink-0 text-xs aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)] aria-pressed:text-[var(--ag-green-strong)]"
          >
            Unread
            {inboxCounts && <InboxCount count={inboxCounts.unread} />}
          </button>
        </div>

        <p id="inbox-search-help" className="sr-only">Search all accessible chats by contact name, visible phone number or message text.</p>
        <div className="space-y-1.5 px-3 pb-2">
          {!agentPortal && user.role !== "AGENT" && (
            <div role="group" aria-label="Assignment filters" className="grid grid-cols-2 gap-1.5">
              {ASSIGNMENT_FILTERS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={assignment === value}
                  aria-describedby={inboxCounts ? `${countDescriptionId}-${value}` : undefined}
                  title={inboxCounts ? `${label} · ${inboxCounts[value].toLocaleString()} ${countNoun} across statuses` : undefined}
                  onClick={() => {
                    setAssignment(value);
                    if (value !== "assigned") setAssignedAgentId("");
                  }}
                  className={`${INBOX_TAB} flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 !px-2`}
                >
                  <span>{label}</span>
                  {inboxCounts && <InboxCount count={inboxCounts[value]} />}
                </button>
              ))}
            </div>
          )}
          {!agentPortal && user.role !== "AGENT" && assignment === "assigned" && (
            <InboxAssigneeFilter selected={assignedAgentId} onChange={setAssignedAgentId} />
          )}
          <div role="group" aria-label="Status filters" className={INBOX_TABS}>
            {STATUS_FILTERS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)} className={INBOX_TAB}>
                {value === "all" ? <><span aria-hidden="true">All</span><span className="sr-only">{label}</span></> : label}
              </button>
            ))}
          </div>
        </div>

        {(secondaryFilterLabels.length > 0 || autoAssign === true) && (
          <div role="group" aria-label="Active inbox filters" className="flex flex-wrap items-center gap-1.5 px-3 pb-2 text-xs">
            {secondaryFilterLabels.map(label => <span key={label} className="max-w-full break-words rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-2 py-1 text-[var(--nx-text)]">{label}</span>)}
            {autoAssign === true && <span className="rounded-xl bg-[var(--nx-control-selected)] px-2 py-1 text-[var(--ag-green-strong)]">Auto-assign on</span>}
            <button type="button" className="nx-workspace-button !min-h-10 !px-2 text-xs" onClick={() => { setShowListFilters(true); listFiltersButton.current?.focus(); }}>Edit filters</button>
          </div>
        )}
          <section id={listFiltersId} hidden={!showListFilters} aria-label="Filters and tools" className="border-t border-[var(--nx-border)] pt-2" onKeyDown={event => {
            if (event.key === "Escape" && !event.defaultPrevented) {
              event.stopPropagation();
              if (showBrowserNotifications) { setShowBrowserNotifications(false); browserNotificationsButton.current?.focus(); }
              else { setShowListFilters(false); listFiltersButton.current?.focus(); }
            }
          }}>
            <div className="flex items-center justify-between gap-2 px-3 pb-2">
              <h3 className="text-xs font-semibold text-[var(--nx-muted)]">Filters and tools</h3>
              <button type="button" aria-label="Close filters and tools" className={INBOX_HEADER_TOOL_BUTTON} onClick={() => { setShowListFilters(false); setShowBrowserNotifications(false); listFiltersButton.current?.focus(); }}><X aria-hidden="true" className="size-4" /></button>
            </div>
        {(onChannelChange || showNumberPicker) && (
          <div role="group" aria-label="Inbox filters" className={`grid shrink-0 gap-2 px-3 pb-2 ${onChannelChange && showNumberPicker ? "grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]" : "grid-cols-1"}`}>
            {onChannelChange && (
              <label className="grid min-w-0 gap-1 text-xs font-semibold text-[var(--nx-muted)]">
                Channel
                <select aria-label="Inbox channel" value={effectiveChannel} className={INBOX_SCOPE_FIELD}
                  disabled={scopeChangeBlocked}
                  onChange={event => {
                    const next = INBOX_CHANNELS.find(item => item.value === event.target.value)?.value;
                    if (next && next !== effectiveChannel && mayChangeScope()) onChannelChange(next);
                  }}>
                  {INBOX_CHANNELS.filter(item => item.value === "ALL" || visibleChannelChoices.includes(item.value)).map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
            )}
            {showNumberPicker && (
              <label className="grid min-w-0 gap-1 text-xs font-semibold text-[var(--nx-muted)]">
                WhatsApp number
                <select
                  aria-label="WhatsApp number"
                  value={numberId ?? ""}
                  disabled={scopeChangeBlocked}
                  onChange={event => { if (mayChangeScope()) onNumberChange(event.target.value); }}
                  className={INBOX_SCOPE_FIELD}
                >
                  <option value="">All numbers</option>
                  {numberId && !numberOptions.some(({ id }) => id === numberId) && (
                    <option value={numberId} disabled>Unavailable number</option>
                  )}
                  {numberOptions.map((number, index) => {
                    const name = [number.label, number.displayPhoneNumber].filter(Boolean).join(" · ");
                    return (
                      <option key={number.id} value={number.id}>
                        {name || (number.isPrimary ? "Primary number" : `Number ${index + 1}`)}
                        {number.status === "DISABLED" ? " (disabled)" : ""}
                      </option>
                    );
                  })}
                </select>
              </label>
            )}
          </div>
        )}
        {whatsAppScope && numberId && (
          <div className="mx-3 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--nx-surface-raised)] px-2.5 py-2 text-xs text-[var(--nx-muted)]">
            <span>Chats for this WhatsApp number</span>
            <Link href={platformAppHref("/inbox?channel=ALL")} aria-disabled={scopeChangeBlocked} onClick={event => { if (!mayChangeScope()) event.preventDefault(); }}
              className="inline-flex min-h-10 items-center font-semibold text-[var(--ag-green-strong)] underline underline-offset-2 aria-disabled:opacity-60">All chats</Link>
          </div>
        )}

        <div role="group" aria-label="Activity filters" className="flex shrink-0 flex-wrap items-end gap-1.5 px-3 pb-2">
          {whatsAppScope && callHistoryFilters && <>
            <button type="button" aria-pressed={callsOnly} title="Chats with saved incoming WhatsApp call history" onClick={() => setCallsOnly(value => !value)} className="nx-workspace-button min-h-10 text-xs aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)]">Calls</button>
            <button type="button" aria-pressed={missedCallsOnly} title="Chats with an actual missed WhatsApp call" onClick={() => setMissedCallsOnly(value => !value)} className="nx-workspace-button min-h-10 text-xs aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)]">Missed calls</button>
          </>}
          {whatsAppScope && <button type="button" aria-pressed={fromAdsOnly} title="Chats with saved Meta ad or post referral information" onClick={() => setFromAdsOnly(value => !value)} className="nx-workspace-button min-h-10 text-xs aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)]">From ads</button>}
          <label className="grid min-w-0 flex-1 basis-[12rem] gap-1 text-xs font-semibold text-[var(--nx-muted)]">
            Bot status
            <select value={botStatus} aria-describedby="inbox-bot-active-help" className={`${INBOX_SCOPE_FIELD} !text-xs`} onChange={event => {
              const next = BOT_STATUS_FILTERS.find(item => item.value === event.target.value);
              if (next) setBotStatus(next.value);
            }}>
              {BOT_STATUS_FILTERS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          {(search || unreadOnly || callsOnly || missedCallsOnly || fromAdsOnly || botStatus !== "all") && <button type="button" className="nx-workspace-button min-h-10 text-xs" onClick={() => { setSearch(""); setSearchQuery(""); setUnreadOnly(false); setCallsOnly(false); setMissedCallsOnly(false); setFromAdsOnly(false); setBotStatus("all"); listFiltersButton.current?.focus(); }}>Clear search and activity</button>}
        </div>
        <p id="inbox-bot-active-help" className={botStatus !== "all" ? "shrink-0 px-3 pb-2 text-xs text-[var(--nx-muted)]" : "sr-only"}>{BOT_STATUS_FILTERS.find(item => item.value === botStatus)?.description}</p>

            <div className="relative flex flex-wrap items-center gap-2 px-3 pb-2" role="group" aria-label="Inbox actions">
            <button type="button" disabled={!whatsAppScope || listLoading || markingInboxRead || markingUnread} onClick={() => void markInboxRead()}
              title={whatsAppScope ? "Mark all WhatsApp chats as read" : "Bulk read is available for WhatsApp chats"} aria-label="Mark all as read" className={INBOX_HEADER_TOOL_BUTTON}>
              <CheckCheck aria-hidden="true" className="h-4 w-4" />
            </button>
            {user.tenantId && (
              <button ref={browserNotificationsButton} type="button" aria-label="Desktop notifications" title="Desktop notifications" aria-expanded={showBrowserNotifications}
                aria-controls={showBrowserNotifications ? "inbox-browser-notifications" : undefined} onClick={() => setShowBrowserNotifications((open) => !open)} className={INBOX_HEADER_TOOL_BUTTON}>
                <BellRing aria-hidden="true" className="size-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setPreference(dark ? "light" : "dark")}
              title={dark ? "Switch to light mode" : "Switch to dark mode"}
              aria-label="Toggle theme"
              className={INBOX_HEADER_TOOL_BUTTON}
            >
              {dark ? (
                <Sun aria-hidden="true" className="h-4 w-4" />
              ) : (
                <Moon aria-hidden="true" className="h-4 w-4" />
              )}
            </button>
          {showBrowserNotifications && (
            <div id="inbox-browser-notifications" className="w-full min-w-0">
              <BrowserPushSettings user={user} allowInboxFallback />
            </div>
          )}
            </div>
        {canManageQuickReplies && (
          <div className={`grid shrink-0 gap-2 px-3 pb-2 pt-1 ${autoAssign !== null ? "grid-cols-2" : "grid-cols-1"}`}>
            {autoAssign !== null && (
              <button type="button" role="switch" aria-label="Auto-assign" aria-checked={autoAssign} disabled={autoAssignSaving} onClick={() => void flipAutoAssign()}
                title="Share new chats among available agents"
                className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-[10px] border px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-70 ${
                  autoAssign
                    ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"
                    : "border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"
                }`}>
                <span aria-hidden="true" className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${autoAssign ? "bg-[#197f5d]" : "bg-[#6a7b74]"}`}>
                  <span className={`absolute left-0.5 top-0.5 size-3 rounded-full bg-[rgb(255,255,255)] transition-transform ${autoAssign ? "translate-x-3" : ""}`} />
                </span>
                <span>Auto-assign {autoAssign ? "on" : "off"}</span>
              </button>
            )}
            <Link href={platformAppHref(`/canned-replies?${quickRepliesQuery}`)} className="nx-workspace-button min-h-10 w-full text-xs">
              <ClipboardList aria-hidden="true" className="size-4" />
              Quick replies
            </Link>
          </div>
        )}
          </section>
        {autoAssignError && <InboxError message={autoAssignError} onDismiss={() => setAutoAssignError(null)} />}
        {readNotice && (
          readNotice.error
            ? <InboxError message={readNotice.text} onDismiss={() => setReadNotice(null)} />
            : <p role="status" className="shrink-0 px-3 pb-2 text-xs">{readNotice.text}</p>
        )}
        {inboxCounts && (
          <div className="sr-only">
            {INBOX_COUNT_FIELDS.map((key) => (
              <span key={key} id={`${countDescriptionId}-${key}`}>
                {inboxCounts[key].toLocaleString()} {key === "unread" && "unread "}{countNoun} across statuses
              </span>
            ))}
          </div>
        )}

        </div>

        {/* Conversation rows */}
        <div className="nx-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {searchWaiting ? <p role="status" className="p-6 text-center text-sm text-[var(--nx-muted)]">Searching chats…</p> : listError ? (
            <div role="alert" className="p-6 text-center text-sm text-[#667781] dark:text-[#b7c2c9]">
              <p>{listError}</p>
              <button type="button" onClick={() => void refresh()} className="mt-2 font-semibold underline" disabled={listLoading}>Retry</button>
            </div>
          ) : listLoading && convos.length === 0 ? (
            <p role="status" className="p-6 text-center text-sm text-[#667781] dark:text-[#8696a0]">Loading chats…</p>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#667781] dark:text-[#8696a0]">
              {unreadOnly
                ? search.trim() ? "No unread chats match your search." : "No unread chats in this view."
                : search.trim() ? "No chats match your search."
                  : assignment !== "all" || statusFilter !== "all" || callsOnly || missedCallsOnly || fromAdsOnly || botStatus !== "all" ? "No chats match these filters."
                  : numberId ? "No chats for this number yet." : EMPTY_INBOX_TEXT[effectiveChannel]}
            </div>
          ) : (
            filtered.map((c) => {
              const last = c.messages[0];
              const active = c.id === selectedId;
              const unreadCount = c.unreadCount ?? 0;
              return (
                <button
                  type="button"
                  key={c.id}
                  aria-current={active || undefined}
                  onClick={() => setSelection((current) => current?.id === c.id ? current : { id: c.id, unread: unreadCount > 0 })}
                  className={`flex w-full items-center gap-2.5 border-b border-[#edf1ef] px-3 py-2 text-left transition-colors dark:border-[#222d34] ${
                    active
                      ? "bg-[#e8f5ed] dark:bg-[#2a3942]"
                      : "hover:bg-[#f4f8f5] dark:hover:bg-[#202c33]"
                  }`}
                >
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-semibold text-white"
                    style={{ backgroundColor: avatarColor(c.contact.id) }}
                  >
                    {initials(contactDisplayName(c.contact))}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">
                        {contactDisplayName(c.contact)}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-[11px] text-[#667781] dark:text-[#8696a0]">
                        {c.lastMessageAt && <time dateTime={c.lastMessageAt} title={`${fmtDay(c.lastMessageAt)} · ${fmtTime(c.lastMessageAt)}`}>{fmtListTime(c.lastMessageAt, listNow)}</time>}
                        {unreadCount > 0 && (
                          <span title={`${unreadCount.toLocaleString()} unread messages`} className="min-w-5 shrink-0 rounded-full bg-[#0b8560] px-1.5 text-center font-semibold tabular-nums text-white">
                            <span aria-hidden="true">{unreadCount > 999 ? "999+" : unreadCount.toLocaleString()}</span>
                            <span className="sr-only">{unreadCount.toLocaleString()} {unreadCount === 1 ? "unread message" : "unread messages"}</span>
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-xs text-[#667781] dark:text-[#8696a0]">
                      {c.channel && c.channel !== "WHATSAPP" && (
                        <span className="rounded-md border border-[#dedee7] bg-white px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-[#6c6c78] dark:border-[#3a4650] dark:bg-[#202c33] dark:text-[#aebac1]">
                          {CHANNEL_LABEL[c.channel] ?? c.channel}
                        </span>
                      )}
                      {last?.direction === "OUTBOUND" && <DeliveryIndicator status={last.status} />}
                      <span className="truncate">
                        {last
                          ? `${last.direction === "OUTBOUND" ? "You: " : ""}${previewText(last)}`
                          : "No messages yet"}
                      </span>
                      {c.isActive && c.pendingSince && (
                        <span className="ml-auto shrink-0 rounded-full bg-sky-100 px-1.5 text-[10px] font-medium text-sky-800 dark:bg-sky-500/20 dark:text-sky-200">
                          Pending
                        </span>
                      )}
                      {!c.agent && (
                        <span className="ml-auto shrink-0 rounded-full bg-amber-100 px-1.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                          Unassigned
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
        className={`min-h-0 min-w-0 flex-1 flex-col ${selectedConvo ? "flex" : "hidden md:flex"}`}
      >
        {!selectedConvo ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 bg-[#f6f8f7] px-4 text-center dark:bg-[#222e35]">
            <div className="mb-1 grid h-12 w-12 place-items-center rounded-[10px] bg-[#e5f3eb] text-[#0b8560] dark:bg-[#27483d] dark:text-[#bce8d3]">
              <MessageCircle aria-hidden="true" className="h-6 w-6" />
            </div>
            <h2 className="text-sm font-semibold">{selectedId && threadLoading ? "Opening conversation…" : "Select a conversation"}</h2>
            {err && selectedId ? <InboxError message={err} onDismiss={() => { setErr(null); setSelection(null); }} />
              : <p className="max-w-xs text-sm text-[#536b60] dark:text-[#a7b9c3]">Open a chat from the list to view and reply to messages.</p>}
          </div>
        ) : (
          <>
            {/* Thread header */}
            <div className="flex min-h-12 shrink-0 items-center gap-2.5 border-b border-[#e3eae6] bg-white px-3 py-1.5 dark:border-[#2a3942] dark:bg-[#202c33]">
              <button
                type="button"
                onClick={() => { setPanelOpen(false); setSelection(null); }}
                className={`${INBOX_TOOL_BUTTON} md:hidden`}
                aria-label="Back to chats"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold text-white"
                style={{
                  backgroundColor: avatarColor(selectedConvo.contact.id),
                }}
              >
                {initials(contactDisplayName(selectedConvo.contact))}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">
                  {contactDisplayName(selectedConvo.contact)}
                </div>
                <div className="truncate text-xs text-[#667781] dark:text-[#8696a0]">
                  {phoneLabel(selectedConvo.contact.phoneNumber, selectedConvo.contact.whatsappUsername)}
                  {selectedConvo.agent
                    ? ` · ${selectedConvo.agent.name}`
                    : " · Unassigned"}
                </div>
              </div>
              {windowRemaining !== null && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-semibold tabular-nums ${windowExpired ? "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200" : "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200"}`}
                  title="WhatsApp reply window"
                  aria-label={windowExpired ? "WhatsApp reply window expired" : `WhatsApp reply window: ${formatWindowRemaining(windowRemaining)} left`}
                >
                  <Clock3 aria-hidden="true" className="size-3" />
                  <span className="hidden sm:inline">{windowExpired ? "Expired" : "Open ·"}</span>
                  {windowExpired ? <span className="sm:hidden">Expired</span> : `${formatWindowRemaining(windowRemaining)} left`}
                </span>
              )}
              {selectedConvo.labels && selectedConvo.labels.length > 0 && (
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
              {selectedThread && (lastInboundAt > 0 || selectedThread.messages.some((message) => message.direction === "INBOUND")) && (
                <button
                  type="button"
                  disabled={markingUnread || markingInboxRead || sending || uploading || sendingLocation || Boolean(sendingFormId) || ("unreadCount" in selectedConvo && (selectedConvo.unreadCount ?? 0) > 0)}
                  onClick={() => void markChatUnread()}
                  aria-label="Mark as unread"
                  title="Mark as unread"
                  className={INBOX_TOOL_BUTTON}
                >
                  <Mail aria-hidden="true" className="h-4 w-4" />
                </button>
              )}
              <button
                ref={detailsButtonRef}
                type="button"
                onClick={() => setPanelOpen((v) => !v)}
                aria-label="Contact details"
                aria-expanded={panelOpen}
                aria-controls={panelOpen ? "inbox-contact-details" : undefined}
                className="nx-workspace-button aria-expanded:bg-[#e6f5ed] aria-expanded:text-[#126248] dark:border-[#34444d] dark:bg-[#202c33] dark:text-[#b7c2c9] dark:aria-expanded:bg-[#27483d] dark:aria-expanded:text-[#c6f0dc]"
              >
                <Info aria-hidden="true" className="h-4 w-4" />
                Details
              </button>
            </div>

            <div
              ref={scrollRef}
              onDragOver={(e) => {
                if (Array.from(e.dataTransfer.types).includes("Files")) {
                  e.preventDefault();
                  if (!freeFormWindowExpired()) setDragOver(true);
                }
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void handleAttach(file);
              }}
              className={`nx-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f6f8f7] px-4 py-4 dark:bg-[#0b141a] ${
                dragOver ? "ring-2 ring-inset ring-[#0b8560]" : ""
              }`}
            >
              {olderCursor && (
                <div className="mb-3 text-center">
                  <button type="button" className="nx-workspace-button min-h-9" disabled={historyLoading} onClick={() => void loadOlderMessages()}>
                    {historyLoading ? "Loading older messages…" : "Load older messages"}
                  </button>
                  {historyError && <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">{historyError}</p>}
                </div>
              )}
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
                      const nativeAutomationFailure = out && !isWhatsApp && (m.aiGenerated || m.inboxHumanReply === false) && m.status === MessageStatus.FAILED;
                      const nativeAutomationStopped = m.failureReason === "Automatic reply stopped because the chat or settings changed." || m.failureReason === "Automatic flow stopped because the chat or settings changed.";
                      return (
                        <div
                          key={m.id}
                          className={`mb-1.5 flex ${out ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`group relative max-w-[75%] rounded-lg px-2.5 py-1.5 text-sm shadow-sm ${
                              out
                                ? "rounded-tr-none bg-[#dff3e7] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]"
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
                                  {linkify(inboxMessageText(m))}
                                </div>
                              )}
                            <div
                              className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] ${
                                out
                                  ? "text-[#667781] dark:text-[#8696a0]"
                                  : "text-[#667781] dark:text-[#8696a0]"
                              }`}
                            >
                              {m.sentFromApp && <span>From phone ·</span>}
                              {fmtTime(m.createdAt)}
                              {out && <DeliveryIndicator status={m.status} unconfirmed={Boolean(nativeAutomationFailure && !nativeAutomationStopped)} />}
                            </div>
                            {nativeAutomationFailure && <p role="alert" className="nx-status-danger mt-2 rounded-md border px-2 py-1.5 text-xs leading-5">
                              {nativeAutomationStopped ? "Automatic reply stopped because the chat or settings changed." : "Automatic delivery is unconfirmed. Check the conversation in the connected channel before sending again."}
                            </p>}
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
                              disabled={windowExpired || channelReadOnly || isTelegram}
                              className="absolute -top-2.5 right-8 hidden rounded-full border border-[#e9edef] bg-white px-1 text-xs shadow-sm group-hover:block disabled:opacity-50 dark:border-[#2a3942] dark:bg-[#2a3942]"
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
                              disabled={isTelegram || channelReadOnly}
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
                                    data-message-id={m.id}
                                    data-emoji={e}
                                    onClick={react}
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

            {err && <InboxError message={err} onDismiss={() => setErr(null)} />}

            {/* Composer */}
            {channelReadOnly ? <p role="status" className="shrink-0 border-t border-red-300 bg-red-50 p-4 text-sm font-medium text-red-800 dark:border-red-500/50 dark:bg-red-500/10 dark:text-red-300">This channel is excluded from your current plan. You can read saved conversations. Replies and chatbot automation are unavailable; contact your workspace administrator about access.</p> : <>
            <div className="relative shrink-0 border-t border-[#e3eae6] bg-white px-3 pt-2 dark:border-[#2a3942] dark:bg-[#202c33]">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                {isWhatsApp && (
                  <p className={windowExpired ? "text-amber-900 dark:text-amber-200" : "text-[#54656f] dark:text-[#b9c3c9]"}>
                    <span className="font-medium" role="status">
                      {windowExpired
                        ? "24-hour WhatsApp reply window expired."
                        : windowRemaining !== null
                          ? "24-hour WhatsApp reply window open"
                          : "24-hour WhatsApp reply window unavailable."}
                    </span>
                    {windowExpired ? (
                      <span> Use an approved template or wait for the contact to reply.</span>
                    ) : windowRemaining !== null ? (
                      <span> · {formatWindowRemaining(windowRemaining)} left</span>
                    ) : (
                      <span> WhatsApp may require an approved template.</span>
                    )}
                  </p>
                )}
                <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
                  <InboxPaymentRequest
                    scopeKey={`${user.tenantId ?? ""}:${user.id}`}
                    conversationId={selectedId}
                    contactName={quickReplyContact?.name ?? "Customer"}
                    contactPhone={quickReplyContact?.phoneNumber ?? ""}
                    ready={Boolean(isWhatsApp && selectedId && thread?.id === selectedId)}
                    windowExpired={windowExpired}
                    onSent={(conversationId) => {
                      if (currentConversationId.current === conversationId) void loadThread(conversationId);
                      void refresh();
                    }}
                  />
                  <div className="flex min-w-0 items-center gap-1.5">
                    <InboxCommercePicker scopeKey={`${user.tenantId ?? ""}:${user.id}`} conversationId={selectedId}
                      contactName={quickReplyContact?.name ?? "Customer"} ready={Boolean(isWhatsApp && selectedId && thread?.id === selectedId)} windowExpired={windowExpired}
                      onSent={conversationId => { if (currentConversationId.current === conversationId) void loadThread(conversationId); void refresh(); }}
                      onInsert={(conversationId, text) => { if (currentConversationId.current !== conversationId || freeFormWindowExpired()) return;
                        const merged = draft ? `${draft}\n\n${text}` : text;
                        if (merged.length > 4096) { setErr("This insertion would exceed the reply limit. Shorten your draft first."); return; }
                        setDraft(merged); composer.current?.focus(); }} />
                    {isWhatsApp && selectedId && thread?.id === selectedId && (
                      <InboxTemplatePicker key={selectedId} conversationId={selectedId} onSent={() => { void loadThread(selectedId); void refresh(); }} />
                    )}
                    {!windowExpired && !activeSequence && !activeQuickReplyReview && (
                      <button
                        type="button"
                        aria-expanded={showQuickReplies}
                        disabled={sendingQuickReply}
                        aria-controls={showQuickReplies ? "inbox-quick-replies" : undefined}
                        onClick={() => {
                          setQuickReplySearch("");
                          setQuickReplyPickerId(showQuickReplies ? null : selectedId);
                        }}
                        className={INBOX_ACTION_BUTTON}
                      >
                        <ClipboardList aria-hidden="true" className="size-3.5" />
                        Quick replies
                      </button>
                    )}
                  </div>
                </div>
              </div>
              {activeQuickReplyReview && (
                <section aria-label="Review quick reply" className="mt-2 rounded-xl border border-[#d8dedc] p-3 text-sm dark:border-[#2a3942]">
                  <h3 className="font-semibold">Review {activeQuickReplyReview.reply.title}</h3>
                  <ol className="mt-2 max-h-[min(10rem,22dvh)] list-decimal space-y-1 overflow-auto pl-5 text-xs">
                    {activeQuickReplyReview.reply.steps?.map((step, index) => (
                      <li key={index} className="break-words">
                        <span className="font-medium capitalize">{step.type === "location_request" ? "Ask for location" : step.type === "phone_request" ? "Ask for phone number" : step.type}</span>
                        {[step.header, step.text, step.caption, step.name, step.address, step.buttons?.join(" · "), step.rows?.map(({ title }) => title).join(" · "), step.footer]
                          .filter((value): value is string => !!value).map((value, part) => (
                            <span key={part} className="block">{renderQuickReply(value, quickReplyContext)}</span>
                          ))}
                      </li>
                    ))}
                  </ol>
                  <div className="mt-3 flex gap-2">
                    <button type="button" className="nx-workspace-button" onClick={() => { setQuickReplyReview(null); composer.current?.focus(); }}>Cancel</button>
                    <button type="button" className="nx-workspace-button nx-workspace-button-primary" onClick={() => void sendQuickReplyNow(activeQuickReplyReview.reply, activeQuickReplyReview.selection.id)}>Send quick reply</button>
                  </div>
                </section>
              )}
              {showQuickReplies && (
                <div id="inbox-quick-replies" className="mt-1 max-h-[min(12rem,30dvh)] overflow-auto rounded-xl border border-[#d8dedc] bg-white p-2 dark:border-[#2a3942] dark:bg-[#233138]">
                  {!shortcutQuery && quickReplies && quickReplies.length > 0 && (
                    <input
                      type="search"
                      aria-label="Search quick replies"
                      placeholder="Search quick replies"
                      value={quickReplySearch}
                      onChange={(event) => setQuickReplySearch(event.target.value)}
                      className="nx-workspace-field mb-1 w-full py-1 text-xs dark:border-[#34444d] dark:bg-[#2a3942]"
                    />
                  )}
                  {quickReplyError ? (
                    <p className="px-2 text-xs text-red-600 dark:text-red-300" role="alert">{quickReplyError}</p>
                  ) : quickReplies === null ? (
                    <p className="px-2 text-xs text-[#54656f] dark:text-[#b9c3c9]">Loading quick replies…</p>
                  ) : quickReplies.length === 0 ? (
                    <p className="px-2 text-xs text-[#54656f] dark:text-[#b9c3c9]">No quick replies saved.</p>
                  ) : matchingQuickReplies.length === 0 ? (
                    <p role="status" className="px-2 text-xs text-[#54656f] dark:text-[#b9c3c9]">No matching quick replies.</p>
                  ) : (
                    <ul ref={quickReplyList} aria-label="Matching quick replies" className="space-y-1">
                      {matchingQuickReplies.map((reply) => (
                        <li key={reply.id}>
                          <button
                            type="button"
                            onClick={() => insertQuickReply(reply)}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") {
                                setQuickReplyPickerId(null);
                                composer.current?.focus();
                              } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                                event.preventDefault();
                                const row = event.currentTarget.parentElement;
                                const neighbor = event.key === "ArrowDown" ? row?.nextElementSibling : row?.previousElementSibling;
                                neighbor?.querySelector("button")?.focus();
                              }
                            }}
                            className="block w-full rounded-xl px-2 py-1 text-left text-xs hover:bg-[#f0f2f5] dark:hover:bg-[#202c33]"
                          >
                            <span className="font-medium">{reply.title}</span>
                            <span className="ml-2 text-[#54656f] dark:text-[#b9c3c9]">{reply.shortcut}</span>
                            {reply.mode === "SEND" && <span className="ml-2 text-[#54656f] dark:text-[#b9c3c9]">Sends immediately</span>}
                            {!!reply.additionalMessages?.length && (
                              <span className="ml-2 text-[#54656f] dark:text-[#b9c3c9]">{reply.additionalMessages.length + 1} messages</span>
                            )}
                            <span className="mt-0.5 block truncate text-[#54656f] dark:text-[#b9c3c9]">{renderQuickReply(reply.body, quickReplyContext)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
            {attachErr && <InboxError message={attachErr} onDismiss={() => setAttachErr(null)} />}
            {selectedAiResult && (
              <section aria-label={selectedAiResult.error ? "AI reply unavailable" : "AI reply draft"} className="shrink-0 border-t border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-3 text-sm text-[var(--nx-text)]">
                {selectedAiResult.error ? <p role="alert">{selectedAiResult.error}</p> : <>
                  <h3 className="font-semibold">AI reply draft</h3>
                  <p className="mt-1 max-h-36 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{selectedAiResult.text}</p>
                  <p className="mt-2 text-xs text-[var(--nx-muted)]">Review before inserting. Your existing reply stays intact; nothing is sent.</p>
                </>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {selectedAiResult.error ? <button type="button" onClick={suggest} disabled={suggesting || windowExpired || !threadReady} className="nx-workspace-button min-h-10 text-sm">Retry AI draft</button> :
                    <button type="button" disabled={windowExpired || !threadReady} onClick={() => {
                      const text = selectedAiResult.text;
                      if (!text || currentSelection.current !== selection) return;
                      setDraft(current => current ? `${current}\n\n${text}` : text);
                      setAiResult(null);
                      composer.current?.focus();
                    }} className="nx-workspace-button min-h-10 text-sm">{draft ? "Append AI draft" : "Insert AI draft"}</button>}
                  <button type="button" aria-label="Dismiss AI draft" onClick={() => setAiResult(null)} className="nx-workspace-button min-h-10 text-sm">Dismiss</button>
                </div>
              </section>
            )}
            {replyTo && !activeSequence && (
              <div className="flex shrink-0 items-center gap-2 border-l-4 border-[#0b8560] bg-[#edf6f1] px-3 py-1.5 dark:bg-[#202c33]">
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
            {activeSequence ? (
              <section
                ref={sequencePanel}
                tabIndex={-1}
                aria-label="Quick reply sequence"
                className="shrink-0 space-y-2 bg-white px-3 py-2 text-xs dark:bg-[#202c33]"
              >
                <h3 className="font-semibold">{activeSequence.title}</h3>
                <p className="text-[#54656f] dark:text-[#b9c3c9]">Review the messages below. Send each one separately in this order.</p>
                <ol className="max-h-[min(12rem,30dvh)] space-y-1.5 overflow-y-auto">
                  {activeSequence.messages.map((message, index) => (
                    <li key={index}>
                      <label className="block">
                        <span className="font-medium">Message {index + 1}</span>
                        {index < activeSequence.next && <span className="ml-2 text-[#056852] dark:text-[#7fe0b6]">Sent</span>}
                        <textarea
                          aria-label={`Message ${index + 1}`}
                          value={message}
                          disabled={sending || windowExpired || index < activeSequence.next ||
                            (index === activeSequence.next && activeSequence.failure?.checkRequired)}
                          maxLength={MAX_TEXT_MESSAGE_LENGTH}
                          rows={2}
                          onChange={(event) => {
                            const value = event.target.value;
                            setSequence((current) => current ? {
                              ...current,
                              messages: current.messages.map((text, i) => i === index ? value : text),
                            } : current);
                          }}
                          className="nx-workspace-field mt-1 w-full resize-y py-1 disabled:opacity-60 dark:border-[#34444d] dark:bg-[#2a3942] dark:text-[#e9edef]"
                        />
                      </label>
                    </li>
                  ))}
                </ol>
                {activeSequence.failure && (
                  <p role="alert" className="text-red-700 dark:text-red-300">
                    {activeSequence.failure.message}
                    {activeSequence.failure.checkRequired && " Check the conversation and verify whether the recipient received it before retrying. If it was sent, discard this sequence."}
                  </p>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => setSequence(null)}
                    className="nx-workspace-button"
                  >
                    Discard sequence
                  </button>
                  {activeSequence.failure?.checkRequired && (
                    <button
                      type="button"
                      disabled={windowExpired || channelReadOnly}
                      onClick={() => setSequence((current) => current?.failure
                        ? { ...current, failure: { ...current.failure, checkRequired: false } }
                        : current)}
                      className="nx-workspace-button"
                    >
                      I checked that it wasn’t sent
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void sendSequenceMessage()}
                    disabled={sending || windowExpired || activeSequence.failure?.checkRequired ||
                      !activeSequence.messages[activeSequence.next].trim()}
                    className="nx-workspace-button nx-workspace-button-primary"
                  >
                    {sending ? "Sending…" : `Send message ${activeSequence.next + 1} of ${activeSequence.messages.length}`}
                  </button>
                </div>
              </section>
            ) : <div className="relative flex shrink-0 flex-wrap items-end gap-1.5 bg-white px-3 py-2 dark:bg-[#202c33]">
              <input
                ref={fileInputRef}
                type="file"
                accept={socialImageOnly ? "image/jpeg,image/png" : "image/jpeg,image/png,video/mp4,video/3gpp,audio/aac,audio/mp4,audio/mpeg,audio/amr,audio/ogg,.mp3,.m4a,.aac,.ogg,.amr,application/pdf,.doc,.docx,.xls,.xlsx,.txt"}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleAttach(f);
                  e.target.value = "";
                }}
              />
              <InboxEmojiPicker
                key={`emoji:${selectedId}`}
                dark={dark}
                disabled={windowExpired || channelReadOnly}
                buttonClassName={INBOX_TOOL_BUTTON}
                onSelect={insertEmoji}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || sending || windowExpired || isTelegram || channelReadOnly}
                title={isTelegram ? "Telegram currently supports plain text only" : socialImageOnly ? "Attach a JPG or PNG image" : "Attach an image, video, audio file, or document"}
                aria-label="Attach"
                className={INBOX_TOOL_BUTTON}
              >
                {uploading ? "…" : <Paperclip className="h-4 w-4" />}
              </button>
              {isWhatsApp && (
                <>
                  <InboxAudioRecorder
                    key={`audio:${selectedId}:${windowExpired}`}
                    disabled={!threadReady || uploading || sending || windowExpired}
                    buttonClassName={INBOX_TOOL_BUTTON}
                    onSend={handleAttach}
                    onPendingChange={onAudioPendingChange}
                  />
                  <button
                    type="button"
                    onClick={sendLocation}
                    disabled={!threadReady || sendingLocation || sending || windowExpired}
                    title="Send your current location as a pin"
                    aria-label="Send location"
                    className={INBOX_TOOL_BUTTON}
                  >
                    {sendingLocation ? "…" : <MapPin aria-hidden="true" className="size-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={toggleSignature}
                    disabled={!threadReady || signatureRequired || windowExpired}
                    aria-pressed={signatureEnabled}
                    aria-label="Include agent signature"
                    title={signatureRequired ? "Agent signature required by workspace" : "Include agent signature on text replies"}
                    className={`${INBOX_TOOL_BUTTON} ${signatureEnabled ? "!border-emerald-500 !text-emerald-700 dark:!text-emerald-300" : ""}`}
                  >
                    <PenLine aria-hidden="true" className="size-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={suggest}
                disabled={!threadReady || suggesting || windowExpired}
                title="Draft a reply with AI"
                aria-label="Draft a reply with AI"
                className={INBOX_TOOL_BUTTON}
              >
                {suggesting ? "…" : <Sparkles className="h-4 w-4" />}
              </button>
              <div className="flex min-w-36 flex-1 items-end gap-2">
                <textarea
                  ref={composer}
                  value={draft}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraft(value);
                    if (isWhatsApp && selectedId && value.trim() && !QUICK_REPLY_COMMAND.test(value.trim()) && !freeFormWindowExpired()) {
                      const now = Date.now();
                      if (lastTypingPing.current?.id !== selectedId || now - lastTypingPing.current.at >= 20_000) {
                        lastTypingPing.current = { id: selectedId, at: now };
                        void api.post(`/api/v1/conversations/${encodeURIComponent(selectedId)}/typing`, {}).catch(() => undefined);
                      }
                    }
                    if (QUICK_REPLY_COMMAND.test(value.trim())) setQuickReplyPickerId(selectedId);
                    else if (shortcutQuery) setQuickReplyPickerId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (showQuickReplies && e.key === "Escape") {
                      e.preventDefault();
                      setQuickReplyPickerId(null);
                    } else if (showQuickReplies && e.key === "ArrowDown") {
                      const firstOption = quickReplyList.current?.querySelector("button");
                      if (firstOption) {
                        e.preventDefault();
                        firstOption.focus();
                      }
                    } else if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      if (showQuickReplies && shortcutQuery) {
                        const reply = matchingQuickReplies.find((item) => item.shortcut.toLowerCase() === shortcutQuery)
                          ?? (matchingQuickReplies.length === 1 ? matchingQuickReplies[0] : undefined);
                        if (reply) insertQuickReply(reply);
                        return;
                      }
                      void send();
                    }
                  }}
                  onPaste={(e) => {
                    const file = Array.from(e.clipboardData?.items ?? [])
                      .find((item) => item.kind === "file" && item.type.startsWith("image/"))
                      ?.getAsFile();
                    if (file) {
                      e.preventDefault();
                      void handleAttach(file);
                    }
                  }}
                  rows={1}
                  disabled={windowExpired || channelReadOnly}
                  aria-label="Message"
                  placeholder={windowExpired ? "Reply window expired" : "Type a message"}
                  className="nx-workspace-field max-h-32 flex-1 resize-none py-2 disabled:opacity-60 dark:border-[#34444d] dark:bg-[#2a3942] dark:text-[#e9edef]"
                />
                <button
                  type="button"
                  onClick={send}
                  disabled={sending || windowExpired || !draft.trim()}
                  aria-label="Send"
                  className="nx-workspace-button nx-workspace-button-primary h-9 w-9 !px-0"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </div>}
            </>}
          </>
        )}
      </section>

      {/* ---------------- Right pane: contact details + AI tools -------------
          The power tools from the previous card-grid inbox, surfaced the way
          WhatsApp surfaces contact info and the editorial Business Panel mockup
          surfaces its "AI summary / Convert to lead" card. */}
      {selectedConvo && panelOpen && (
        <>
          <div aria-hidden="true" onClick={closeDetails} className="absolute inset-0 z-20 bg-slate-950/25 min-[1440px]:hidden" />
          <aside id="inbox-contact-details" aria-label="Contact details" className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[320px] shrink-0 flex-col overflow-y-auto border-l border-[#e3eae6] bg-white shadow-lg dark:border-[#2a3942] dark:bg-[#111b21] min-[1440px]:static min-[1440px]:z-auto min-[1440px]:shadow-none">
          <div className="flex min-h-10 shrink-0 items-center justify-between border-b border-[#e3eae6] bg-white px-3 py-1.5 dark:border-[#2a3942] dark:bg-[#202c33]">
            <span className="text-sm font-semibold">Contact details</span>
            <button
              ref={closeDetailsButtonRef}
              type="button"
              onClick={closeDetails}
              aria-label="Close details"
              className={INBOX_TOOL_BUTTON}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-col items-center gap-1 border-b border-[#e9edef] p-5 dark:border-[#2a3942]">
            <span
              className="grid h-20 w-20 place-items-center rounded-full text-2xl font-semibold text-white"
              style={{ backgroundColor: avatarColor(selectedConvo.contact.id) }}
            >
              {initials(contactDisplayName(selectedConvo.contact))}
            </span>
            <p className="mt-2 max-w-full break-words text-center text-base font-medium">
              {contactDisplayName(selectedConvo.contact)}
            </p>
            <p className="text-sm text-[#667781] dark:text-[#8696a0]">
              {phoneLabel(selectedConvo.contact.phoneNumber, selectedConvo.contact.whatsappUsername)}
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
                className="w-full nx-workspace-button min-h-8 rounded-lg px-3 text-xs"
              >
                <CalendarClock className="h-3.5 w-3.5" />
                Schedule follow-up
              </button>
              {isWhatsApp && (
                <button
                  type="button"
                  aria-expanded={showFormPicker}
                  onClick={() => {
                    setForms(null);
                    setFormError(null);
                    setFormPickerId(showFormPicker ? null : selectedId);
                  }}
                  disabled={!selectedThread || windowExpired}
                  className="w-full nx-workspace-button min-h-8 rounded-lg px-3 text-xs"
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  Send form
                </button>
              )}
              {thread?.id === selectedId && ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"].includes(thread?.channel ?? "") && typeof thread?.chatbotPaused === "boolean" && (() => {
                const btn = "rounded-lg border border-[#e9edef] px-2 py-1.5 text-xs font-medium text-[#111b21] transition hover:bg-[#f0f2f5] disabled:opacity-50 dark:border-[#2a3942] dark:text-[#e9edef] dark:hover:bg-[#202c33]";
                const until = thread.chatbotPausedUntil ? new Date(thread.chatbotPausedUntil) : null;
                const paused = thread.chatbotPaused && (!until || until > new Date());
                const busy = chatbotUpdateId === thread.id;
                return paused ? (
                  <button type="button" disabled={busy} className={btn}
                    title={isWhatsApp ? "Chatbot flows and AI auto-replies are paused for this chat." : "AI auto-replies are paused for this chat."}
                    data-conversation-id={thread.id} data-pause-action="resume" onClick={toggleChatbotPause}>
                    {busy ? "Updating…" : until ? `Resume chatbot (paused until ${until.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })})` : "Resume chatbot"}
                  </button>
                ) : (
                  <>
                    <button type="button" disabled={busy} className={btn}
                      title={isWhatsApp ? "Pause chatbot flows and AI auto-replies for 2 hours, then resume on their own." : "Pause AI auto-replies for 2 hours, then resume on their own."}
                      data-conversation-id={thread.id} data-pause-action="pause-2h" onClick={toggleChatbotPause}>
                      {busy ? "Updating…" : "Pause bot 2 h"}
                    </button>
                    <button type="button" disabled={busy} className={btn}
                      title={isWhatsApp ? "Pause chatbot flows and AI auto-replies for this chat until you resume them." : "Pause AI auto-replies for this chat until you resume them."}
                      data-conversation-id={thread.id} data-pause-action="pause" onClick={toggleChatbotPause}>
                      Pause bot
                    </button>
                  </>
                );
              })()}
              {thread?.id === selectedId && thread && (
                <button type="button" disabled={chatbotUpdateId === thread.id || channelReadOnly}
                  title={thread.pendingSince ? "Back to Open" : "Waiting on the customer. Moves back to Open when they reply."}
                  onClick={() => void togglePending(thread.id, !thread.pendingSince)}
                  className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">
                  {thread.pendingSince ? "Pending · mark open" : "Mark pending"}
                </button>
              )}
              {thread?.id === selectedId && thread && (
                <button type="button" disabled={chatbotUpdateId === thread.id || channelReadOnly}
                  title="Add this customer to your sales pipeline"
                  onClick={() => void createDealFromChat(thread.id, thread.contact)}
                  className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">
                  Create deal
                </button>
              )}
              {thread?.id === selectedId && thread && (
                <button type="button" disabled={channelReadOnly}
                  title="Give this to the right person, such as a developer"
                  onClick={() => setTaskFor({ conversationId: thread.id, name: thread.contact.name || "this customer" })}
                  className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">
                  Create task
                </button>
              )}
              {callsEnabled && isWhatsApp && thread?.id === selectedId && thread && !thread.contact.whatsappBlockedAt && (
                <button type="button" disabled={channelReadOnly}
                  title="Meta needs the customer's permission before you can call"
                  onClick={() => startWhatsAppCall({ conversationId: thread.id, name: thread.contact.name || "this customer" })}
                  className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">
                  Call on WhatsApp
                </button>
              )}
              {isWhatsApp && thread?.id === selectedId && thread && isUsernameOnly(thread.contact.phoneNumber) && (
                <button type="button" disabled={chatbotUpdateId === thread.id || channelReadOnly || windowExpired}
                  title="This customer uses a WhatsApp username and has not shared a number."
                  onClick={() => void askForPhone(thread.id)}
                  className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">
                  Ask for phone number
                </button>
              )}
              {isWhatsApp && thread?.id === selectedId && thread && (
                <button type="button" disabled={chatbotUpdateId === thread.id || channelReadOnly}
                  title={thread.contact.whatsappBlockedAt ? "Let this customer message you again" : "Stop messages both ways on WhatsApp"}
                  onClick={() => void toggleBlocked(thread.id, !thread.contact.whatsappBlockedAt)}
                  className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">
                  {thread.contact.whatsappBlockedAt ? "Unblock customer" : "Block customer"}
                </button>
              )}
              {thread && dealNotice?.conversationId === thread.id && (
                <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-[#54656f] dark:text-[#8696a0]">
                  {dealNotice.text} <a href={dealNotice.dealId ? `/deals/${dealNotice.dealId}` : "/pipelines"} className={INBOX_ACTION_BUTTON}>{dealNotice.dealId ? "Open deal" : "Open pipeline"}</a>
                </p>
              )}
              {thread && taskNotice?.conversationId === thread.id && (
                <p role="status" className="flex flex-wrap items-center gap-2 text-xs text-[#54656f] dark:text-[#8696a0]">
                  {taskNotice.text} <a href={`/agent-tasks?task=${taskNotice.id}`} className={INBOX_ACTION_BUTTON}>Open task</a>
                </p>
              )}
            </div>
            {showFormPicker && (forms !== null || !formError) && (
              <div className="mt-2 rounded-lg border border-[#e9edef] p-2 dark:border-[#2a3942]">
                {forms === null ? (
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
                          type="button"
                          onClick={() => void sendForm(f.id)}
                          disabled={sendingFormId !== null || channelReadOnly}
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

          {selectedId && (user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD") && (
            <div key={selectedId}>
              <InboxAssignment conversationId={selectedId} assignee={selectedConvo.agent} onSaved={refresh} />
              <InboxCustomerActivity conversationId={selectedId} />
            </div>
          )}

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
                  className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs"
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
        </>
      )}

      {taskFor && (
        <TaskComposer conversationId={taskFor.conversationId} about={`the chat with ${taskFor.name}`} onClose={() => setTaskFor(null)}
          onCreated={(task) => { setTaskNotice({ conversationId: taskFor.conversationId, id: task.id, text: task.assigneeName ? `Task given to ${task.assigneeName}.` : "Task created. Nobody has it yet." }); setTaskFor(null); }} />
      )}
      {showFollowUp && selectedConvo && (
        <FollowUpComposer
          userRole={user.role}
          userName={user.name}
          contactId={selectedConvo.contact.id}
          conversationId={selectedConvo.id}
          contextLabel={contactDisplayName(selectedConvo.contact)}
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
