"use client";

import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useRouter } from "next/navigation";
import { languageName } from "@/lib/templateLanguages";
import { TemplateLanguage } from "./TemplateLanguage";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Calendar, Check, ChevronDown, Download, FileSpreadsheet, LayoutTemplate, ListFilter, MapPin, MessageSquare, Phone, RefreshCw, Search, Send, Target, Upload, Users, X } from "lucide-react";
import { Permissions, RolePermissions, validateMediaUpload, WA_MEDIA } from "@nexaflow/shared";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError, uploadCampaignGif, uploadInboxMedia } from "../../../src/lib/api";
import { takeAiDraft } from "../../../src/lib/aiDraftHandoff";

interface TemplateButtonLite {
  type: string;
  text: string;
}
interface TemplateLite {
  id: string;
  name: string;
  category: string;
  language: string;
  status: string;
  headerType?: string | null;
  headerText?: string | null;
  headerMediaUrl?: string | null;
  bodyText: string;
  footerText?: string | null;
  buttons?: TemplateButtonLite[] | null;
  templateType?: string | null;
  offer?: { text: string; hasExpiration?: boolean } | null;
}

const BTN_ICON: Record<string, string> = {
  URL: "🔗 ",
  PHONE_NUMBER: "📞 ",
  COPY_CODE: "📋 ",
  FLOW: "➡️ ",
  CATALOG: "🛍️ ",
  MPM: "🛍️ ",
  ORDER_DETAILS: "🧾 ",
  OTP: "🔑 ",
};

const STEPS = ["Details", "Audience", "Message", "Review"] as const;
const STEP_DESCRIPTIONS = ["Name and timing", "Who receives it", "What it says", "Check and send"] as const;
const AUDIENCE_SOURCES = [
  { value: "all", label: "All contacts", icon: Users },
  { value: "numbers", label: "Paste numbers", icon: Phone },
  { value: "csv", label: "Upload CSV", icon: FileSpreadsheet },
  { value: "group", label: "Saved contact group", icon: Users },
  { value: "filter", label: "Filtered contacts", icon: ListFilter },
  { value: "retarget", label: "Retarget", icon: Target },
] as const;
const RETARGET_STATES = [
  { value: "delivered", label: "Delivered" },
  { value: "read", label: "Read" },
  { value: "not_read", label: "Delivered but not read" },
  { value: "replied", label: "Replied" },
  { value: "not_replied", label: "Did not reply" },
  { value: "failed", label: "Failed" },
] as const;
type RetargetState = (typeof RETARGET_STATES)[number]["value"];
const TIMING_OPTIONS = [
  { value: "now", label: "Send now", description: "Queue it when you confirm.", icon: Send },
  { value: "schedule", label: "Schedule", description: "Choose a date and time.", icon: Calendar },
] as const;
const CHOICE_CARD = "relative flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3.5 py-3 text-left text-sm font-semibold text-[var(--nx-text)] transition-colors hover:border-[var(--nx-border-strong)] hover:bg-[var(--nx-surface-raised)] has-[:checked]:border-[var(--nx-control-selected-border)] has-[:checked]:bg-[var(--nx-control-selected)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--ag-green-strong)]";
const TEMPLATE_CATEGORY_TONES: Record<string, string> = {
  MARKETING: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
  UTILITY: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  AUTHENTICATION: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
};
type AudienceMode = (typeof AUDIENCE_SOURCES)[number]["value"];
type SendMode = "now" | "schedule";
type TemplateVariant = "A" | "B";
const CAMPAIGNS_PATH = "/dashboard/campaigns";
const MAX_RECIPIENTS = 100_000;
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MIN_REPEAT_RUNS = 2;
const MAX_REPEAT_RUNS = 24;
const REPEAT_FREQUENCIES = { DAILY: "Daily", WEEKLY: "Weekly", MONTHLY: "Monthly", YEARLY: "Yearly" } as const;
const MAX_PERSONAL_ROWS = 20_000;
const HEADER_MEDIA = { IMAGE: "image", VIDEO: "video", DOCUMENT: "document", GIF: "gif" } as const;
type HeaderMediaKind = (typeof HEADER_MEDIA)[keyof typeof HEADER_MEDIA];
type LocationFields = { latitude: string; longitude: string; name: string; address: string };
const EMPTY_LOCATION: LocationFields = { latitude: "", longitude: "", name: "", address: "" };
const RETRY_HOURS = [0, 4, 6, 12, 24, 48] as const;
const MAX_HEADER_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_GIF_UPLOAD_BYTES = 3_500_000;
const COUNTRIES = [
  { id: "IN", name: "India", code: "91", lengths: [10], trunk: "0" },
  { id: "US", name: "United States and Canada", code: "1", lengths: [10] },
  { id: "GB", name: "United Kingdom", code: "44", lengths: [10], trunk: "0" },
  { id: "AE", name: "United Arab Emirates", code: "971", lengths: [8, 9], trunk: "0" },
  { id: "AU", name: "Australia", code: "61", lengths: [9], trunk: "0" },
  { id: "SG", name: "Singapore", code: "65", lengths: [8] },
  { id: "SA", name: "Saudi Arabia", code: "966", lengths: [9], trunk: "0" },
  { id: "NP", name: "Nepal", code: "977", lengths: [8, 10], trunk: "0" },
  { id: "BD", name: "Bangladesh", code: "880", lengths: [9, 10], trunk: "0" },
  { id: "PK", name: "Pakistan", code: "92", lengths: [10], trunk: "0" },
] satisfies Array<{ id: string; name: string; code: string; lengths: number[]; trunk?: string }>;
type DialCountry = (typeof COUNTRIES)[number];
const PHONE_COLUMN_NAME = /^(?:phone|mobile|whatsapp|contact|tel|number)(?:[\s_-]*(?:no\.?|number|phone|mobile))?$/i;

function normalizeNumber(input: string, country?: DialCountry) {
  const value = input.trim().replace(/^"|"$/g, "");
  if (!value || PHONE_COLUMN_NAME.test(value)) return "";
  if (!/^\+?[\d\s().-]+$/.test(value)) return null;

  let digits = value.replace(/\D/g, "");
  const hasPlus = value.startsWith("+");
  if (!hasPlus && digits.startsWith("00")) {
    digits = digits.slice(2);
    return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
  }
  if (country && !hasPlus) {
    const national = country.trunk && digits.startsWith(country.trunk) ? digits.slice(country.trunk.length) : digits;
    if (country.lengths.includes(national.length) && /^[1-9]\d+$/.test(national)) return `+${country.code}${national}`;
    return null;
  }
  return /^\d{7,15}$/.test(digits) && (!hasPlus || !digits.startsWith("0")) ? `${hasPlus ? "+" : ""}${digits}` : null;
}

function headerMediaKind(headerType?: string | null): HeaderMediaKind | undefined {
  const type = headerType?.toUpperCase();
  return type && Object.hasOwn(HEADER_MEDIA, type) ? HEADER_MEDIA[type as keyof typeof HEADER_MEDIA] : undefined;
}

function locationValues(fields: LocationFields) {
  const latitude = Number(fields.latitude);
  const longitude = Number(fields.longitude);
  if (!fields.latitude.trim() || !fields.longitude.trim() || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
    !Number.isFinite(longitude) || Math.abs(longitude) > 180) return null;
  const name = fields.name.trim();
  const address = fields.address.trim();
  return { latitude, longitude, ...(name && { name }), ...(address && { address }) };
}

function CampaignLocationFields({ value, onChange, variant }: {
  value: LocationFields;
  onChange: (value: LocationFields) => void;
  variant?: "A" | "B";
}) {
  const fieldClass = "nx-workspace-field mt-1 min-h-10 w-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:[outline-color:var(--ag-green-strong)]";
  const fields = [
    { key: "latitude", label: "Latitude", limit: 90, example: "19.076" },
    { key: "longitude", label: "Longitude", limit: 180, example: "72.8777" },
  ] as const;
  return (
    <fieldset className="space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 pb-4">
      <legend className="px-1 text-sm font-semibold text-[var(--nx-text)]">{variant ? `Variant ${variant} location header` : "Campaign location header"}</legend>
      <p className="text-xs text-[var(--nx-muted)]">Recipients will see a map pin above the message.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(({ key, label, limit, example }) => (
          <label key={key} className="min-w-0 text-sm text-[var(--nx-text)]">
            {label}
            <input type="number" inputMode="decimal" min={-limit} max={limit} step="any" value={value[key]} placeholder={example}
              aria-required="true" aria-invalid={value[key] !== "" && Math.abs(Number(value[key])) > limit}
              onChange={(event) => onChange({ ...value, [key]: event.target.value })} className={fieldClass} />
            <span className="mt-1 block text-xs text-[var(--nx-muted)]">−{limit} to {limit}</span>
          </label>
        ))}
        <label className="min-w-0 text-sm text-[var(--nx-text)]">
          Location name <span className="text-[var(--nx-muted)]">(optional)</span>
          <input value={value.name} maxLength={200} onChange={(event) => onChange({ ...value, name: event.target.value })} className={fieldClass} />
        </label>
        <label className="min-w-0 text-sm text-[var(--nx-text)]">
          Address <span className="text-[var(--nx-muted)]">(optional)</span>
          <input value={value.address} maxLength={500} onChange={(event) => onChange({ ...value, address: event.target.value })} className={fieldClass} />
        </label>
      </div>
    </fieldset>
  );
}

function publicMediaUrl(value?: string | null) {
  if (!value || !/^https:\/\/\S+$/i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || !url.hostname.includes(".") || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) || url.hostname.replace(/\.$/, "").endsWith(".localhost")) return null;
    return url.href;
  } catch {
    return null;
  }
}

// Where a template value comes from. Contact tokens are filled per person by
// the server; "{{csv:Column}}" is turned into per-number values on submit.
const VALUE_SOURCES = [
  { key: "fixed", label: "Same text for everyone" },
  { key: "{{contact.first_name}}", label: "Contact's first name" },
  { key: "{{contact.name}}", label: "Contact's full name" },
  { key: "{{contact.phone}}", label: "Contact's phone number" },
  { key: "field", label: "Contact field…" },
] as const;
const sourceOf = (v: string | undefined) => {
  const value = (v ?? "").trim();
  if (value.startsWith("{{csv:")) return "csv";
  if (value.startsWith("{{contact.field:")) return "field";
  return VALUE_SOURCES.some((s) => s.key === value) ? value : "fixed";
};
const tokenLabel = (v: string) => {
  const csv = v.match(/^\{\{csv:(.+)\}\}$/);
  if (csv) return `[${csv[1]}]`;
  const field = v.match(/^\{\{contact\.field:(.+)\}\}$/);
  if (field) return `[${field[1]}]`;
  return VALUE_SOURCES.find((s) => s.key === v) ? `[${VALUE_SOURCES.find((s) => s.key === v)!.label.replace("Contact's ", "")}]` : v;
};

/** Minimal CSV reader: commas or semicolons, double-quoted cells. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === "," || ch === ";") { cells.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    cells.push(cur.trim());
    rows.push(cells);
  }
  return rows;
}
type RepeatFrequency = keyof typeof REPEAT_FREQUENCIES;

interface ContactGroup {
  id: string;
  name: string;
  memberCount: number;
}

function parseNumbers(values: Iterable<string>, country?: DialCountry) {
  const unique = new Map<string, string>();
  let invalid = 0;
  let duplicates = 0;
  for (const input of values) {
    const number = normalizeNumber(input, country);
    if (number === "") continue;
    if (number === null) {
      invalid += 1;
      continue;
    }
    const digits = number.replace(/^\+/, "");
    if (unique.has(digits)) {
      duplicates += 1;
    } else {
      unique.set(digits, number);
    }
  }
  return { numbers: [...unique.values()], invalid, duplicates };
}

function parseLocalScheduleTime(value: string): Date | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  // The browser normalizes nonexistent wall-clock times during a DST jump.
  const wallClock = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return wallClock.toISOString().slice(0, 16) === value ? date : null;
}

function isFutureSchedule(date: Date | null, now = Date.now()): date is Date {
  return date !== null && date.getTime() > now;
}

function formatScheduleTime(date: Date) {
  return date.toLocaleString(undefined, {
    month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "shortOffset",
  });
}

function repeatDates(firstLocalTime: string, frequency: RepeatFrequency, interval: number, totalRuns: number, until?: string) {
  const first = new Date(`${firstLocalTime}Z`);
  const out: Array<Date | null> = [];
  for (let i = 0; i < totalRuns; i++) {
    const t = new Date(first);
    const steps = i * interval;
    if (frequency === "DAILY") t.setUTCDate(t.getUTCDate() + steps);
    else if (frequency === "WEEKLY") t.setUTCDate(t.getUTCDate() + 7 * steps);
    else {
      // Keep the day of the month, clamped to shorter months.
      const months = frequency === "MONTHLY" ? steps : 12 * steps;
      const target = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + months, 1, first.getUTCHours(), first.getUTCMinutes()));
      const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
      target.setUTCDate(Math.min(first.getUTCDate(), lastDay));
      t.setTime(target.getTime());
    }
    const local = t.toISOString().slice(0, 16);
    if (i > 0 && until && local.slice(0, 10) > until) break;
    out.push(parseLocalScheduleTime(local));
  }
  return out;
}

function templateVariables(template: TemplateLite | null): number[] {
  return [...new Set(Array.from((template?.bodyText ?? "").matchAll(/\{\{\s*(\d+)\s*\}\}/g), (match) => Number(match[1])))].sort((a, b) => a - b);
}

function MessagePreviewBody({ body, values }: { body: string; values: string[] }) {
  return <div className="whitespace-pre-wrap break-words">
    {body.split(/(\{\{\s*\d+\s*\}\})/).map((part, index) => {
      const variable = part.match(/^\{\{\s*(\d+)\s*\}\}$/);
      if (!variable) return part;
      const value = values[Number(variable[1]) - 1]?.trim();
      return value ? tokenLabel(value) : <mark key={index} className="rounded bg-amber-100 px-1 text-amber-800">{part}</mark>;
    })}
  </div>;
}

function TemplateVariableFields({ variables, values, onChange, csvColumns = [] }: {
  variables: number[]; values: string[]; onChange: (values: string[]) => void; csvColumns?: string[];
}) {
  if (variables.length === 0) return null;
  const set = (number: number, value: string) => {
    const next = [...values];
    next[number - 1] = value;
    onChange(next);
  };
  return (
    <div className="mt-3 space-y-3">
      <p className="text-xs text-[var(--nx-muted)]">Choose what fills each variable in the message.</p>
      {variables.map((number) => {
        const value = values[number - 1] ?? "";
        const source = sourceOf(value);
        return (
          <div key={number} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3">
            <label className="grid gap-1.5 text-xs font-medium text-[var(--nx-text)]">
              {`Value {{${number}}} comes from`}
              <select value={source === "csv" ? value : source} className="nx-workspace-field nx-workspace-select min-h-10 w-full"
                onChange={(e) => {
                  const pick = e.target.value;
                  set(number, pick === "fixed" ? "" : pick === "field" ? "{{contact.field:}}" : pick);
                }}>
                {VALUE_SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                {csvColumns.map((c) => <option key={c} value={`{{csv:${c}}}`}>Column “{c}” in your file</option>)}
              </select>
            </label>
            {source === "fixed" && (
              <input value={value} maxLength={1024} placeholder="Text everyone gets" onChange={(e) => set(number, e.target.value)} className="nx-workspace-field mt-2 min-h-10 w-full focus-visible:[outline-color:var(--ag-green-strong)] focus-visible:outline-2 focus-visible:-outline-offset-2" aria-label={`Text for {{${number}}}`} />
            )}
            {source === "field" && (
              <input value={value.replace(/^\{\{contact\.field:|\}\}$/g, "")} maxLength={64} placeholder="Field key, e.g. city"
                onChange={(e) => set(number, `{{contact.field:${e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "")}}}`)}
                className="nx-workspace-field mt-2 min-h-10 w-full focus-visible:[outline-color:var(--ag-green-strong)] focus-visible:outline-2 focus-visible:-outline-offset-2" aria-label={`Contact field for {{${number}}}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function CreateBroadcastPage() {
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const router = useRouter();

  const [step, setStep] = useState(0);
  const [lastVisitedStep, setLastVisitedStep] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  const [name, setName] = useState("");
  // AI command bar handoff (ADR-094): start with the drafted campaign name.
  useEffect(() => {
    const ai = takeAiDraft("campaign");
    if (ai) setName(ai.name);
  }, []);
  const [rawNumbers, setRawNumbers] = useState("");
  const [countryId, setCountryId] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [audienceMode, setAudienceMode] = useState<AudienceMode>("group");
  const [groups, setGroups] = useState<ContactGroup[]>([]);
  const [groupId, setGroupId] = useState("");
  const [groupState, setGroupState] = useState<"loading" | "ready" | "error">("loading");
  const [sourceCampaigns, setSourceCampaigns] = useState<Array<{ id: string; name: string }>>([]);
  const [sourceCampaignState, setSourceCampaignState] = useState<"loading" | "ready" | "error">("loading");
  const [sourceCampaignId, setSourceCampaignId] = useState("");
  const [retargetStates, setRetargetStates] = useState<RetargetState[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [templates, setTemplates] = useState<TemplateLite[]>([]);
  // Every version in any status, to show which languages of a template exist.
  const [templateVersions, setTemplateVersions] = useState<TemplateLite[]>([]);
  const [templateLanguage, setTemplateLanguage] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [templateSearch, setTemplateSearch] = useState("");
  const [templatePicker, setTemplatePicker] = useState<TemplateVariant | null>(null);
  const [headerMediaUrl, setHeaderMediaUrl] = useState("");
  const [headerMediaError, setHeaderMediaError] = useState<string | null>(null);
  const [headerMediaUploading, setHeaderMediaUploading] = useState(false);
  const [headerMediaName, setHeaderMediaName] = useState<string | null>(null);
  const [locationA, setLocationA] = useState<LocationFields>(EMPTY_LOCATION);
  const [locationB, setLocationB] = useState<LocationFields>(EMPTY_LOCATION);
  const [valuesA, setValuesA] = useState<string[]>([]);
  const [abEnabled, setAbEnabled] = useState(false);
  // Limited-time offer values (ADR-075): when the countdown ends, and the coupon.
  const [offerEnds, setOfferEnds] = useState("");
  const [offerCoupon, setOfferCoupon] = useState("");
  const [templateBId, setTemplateBId] = useState("");
  const [valuesB, setValuesB] = useState<string[]>([]);
  const [allocationA, setAllocationA] = useState(50);
  const [previewVariant, setPreviewVariant] = useState<TemplateVariant>("A");
  const [templateState, setTemplateState] = useState<"loading" | "ready" | "error">("loading");
  const [templateCounts, setTemplateCounts] = useState({ draft: 0, inReview: 0 });
  const [syncingTemplates, setSyncingTemplates] = useState(false);
  const [templateSyncError, setTemplateSyncError] = useState<string | null>(null);
  const [templateConnection, setTemplateConnection] = useState<{ userId: string; configured: boolean } | null>(null);
  const [sendMode, setSendMode] = useState<SendMode>("now");
  const [confirmed, setConfirmed] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [recurrenceEnabledFor, setRecurrenceEnabledFor] = useState<string | null>(null);
  const [gifEnabledFor, setGifEnabledFor] = useState<string | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [frequency, setFrequency] = useState<RepeatFrequency>("WEEKLY");
  const [repeatInterval, setRepeatInterval] = useState("1");
  const [repeatRuns, setRepeatRuns] = useState("");
  const [repeatEnd, setRepeatEnd] = useState<"runs" | "date" | "forever">("runs");
  const [showInInbox, setShowInInbox] = useState(true);
  const [retryAfterHours, setRetryAfterHours] = useState<(typeof RETRY_HOURS)[number]>(24);
  const [repeatUntil, setRepeatUntil] = useState("");
  // Filtered audience (re-checked at every send).
  const [filterTags, setFilterTags] = useState("");
  const [filterTagMode, setFilterTagMode] = useState<"any" | "all">("any");
  const [filterActiveDays, setFilterActiveDays] = useState("");
  const [filterQuietDays, setFilterQuietDays] = useState("");
  const [audiencePreview, setAudiencePreview] = useState<{ key: string; count: number; excluded: number } | null>(null);
  const [audiencePreviewError, setAudiencePreviewError] = useState<string | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [dailyLimit, setDailyLimit] = useState<number | null>(null);
  // Multi-column CSV: header row, the phone column and the rows.
  const [csv, setCsv] = useState<{ headers: string[]; phoneCol: number; rows: string[][] } | null>(null);
  const [singleColumnCsv, setSingleColumnCsv] = useState("");
  const [submissionMode, setSubmissionMode] = useState<"draft" | "dispatch" | null>(null);
  const busy = submissionMode !== null;
  const [err, setErr] = useState<string | null>(null);

  const [savedDraft, setSavedDraft] = useState(false);
  const submission = useRef(false);
  const activeHeading = useRef<HTMLHeadingElement>(null);
  const templateDialog = useRef<HTMLDialogElement>(null);
  const templateSearchInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (sendMode !== "schedule" && !offerEnds) return;
    setClock(Date.now());
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [sendMode, offerEnds]);
  const userId = user?.id;
  const permissions = user ? RolePermissions[user.role] : [];
  const canAddLanguage = permissions.includes(Permissions.TEMPLATE_SUBMIT) &&
    (!access || access.permissions.includes(Permissions.TEMPLATE_SUBMIT));
  const canConfigureWhatsApp = permissions.includes(Permissions.WABA_CONFIGURE) &&
    (!access || access.permissions.includes(Permissions.WABA_CONFIGURE));
  const missingTemplateConnection = templateConnection?.userId === userId && templateConnection?.configured === false;
  const recurrenceEnabled = recurrenceEnabledFor === userId;
  const nativeGifEnabled = Boolean(userId && gifEnabledFor === userId);

  useEffect(() => {
    if (step !== 2 || templateState !== "ready" || templates.length || !userId || !canConfigureWhatsApp) return;
    const controller = new AbortController();
    void api.get<{ wabaId: string | null; hasAccessToken: boolean }>("/api/v1/whatsapp/config", { signal: controller.signal, cache: "no-store" })
      .then((config) => {
        if (!controller.signal.aborted) setTemplateConnection({ userId, configured: Boolean(config.wabaId && config.hasAccessToken) });
      }).catch(() => {
        if (!controller.signal.aborted) setTemplateConnection(null);
      });
    return () => controller.abort();
  }, [canConfigureWhatsApp, step, templateState, templates.length, userId]);

  const loadTemplates = useCallback(async (signal?: AbortSignal) => {
    setTemplateState("loading");
    try {
      const rows = await api.get<TemplateLite[]>("/api/v1/templates", { signal });
      if (!signal?.aborted) {
        setTemplates(rows.filter((template) => template.status === "APPROVED"));
        setTemplateVersions(rows);
        setTemplateCounts({
          draft: rows.filter((template) => template.status === "DRAFT").length,
          inReview: rows.filter((template) => template.status === "SUBMITTED" || template.status === "PENDING").length,
        });
        setTemplateState("ready");
      }
    } catch {
      if (!signal?.aborted) setTemplateState("error");
    }
  }, []);

  async function syncApprovedTemplates() {
    setSyncingTemplates(true);
    setTemplateSyncError(null);
    try {
      await api.post("/api/v1/templates/sync", {});
      await loadTemplates();
    } catch (error) {
      setTemplateSyncError(error instanceof ApiClientError ? error.message : "Couldn't sync templates from Meta. Try again.");
    } finally {
      setSyncingTemplates(false);
    }
  }

  const loadGroups = useCallback(async (signal?: AbortSignal) => {
    setGroupState("loading");
    try {
      const rows = await api.get<ContactGroup[]>("/api/v1/contact-groups", { signal });
      if (!signal?.aborted) {
        setGroups(rows);
        setGroupState("ready");
      }
    } catch {
      if (!signal?.aborted) setGroupState("error");
    }
  }, []);

  const loadSourceCampaigns = useCallback(async (signal?: AbortSignal) => {
    setSourceCampaignState("loading");
    try {
      const rows = await api.get<Array<{ id: string; name: string; status: string; startedAt?: string | null }>>("/api/v1/campaigns", { signal });
      if (!signal?.aborted) {
        setSourceCampaigns(rows.filter((campaign) => campaign.startedAt || ["RUNNING", "COMPLETED", "FAILED"].includes(campaign.status)));
        setSourceCampaignState("ready");
      }
    } catch {
      if (!signal?.aborted) setSourceCampaignState("error");
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void loadTemplates(controller.signal);
    void loadGroups(controller.signal);
    void api.get<{ recurrenceEnabled: boolean; dailyLimit?: number | null; nativeGifEnabled?: boolean }>("/api/v1/campaigns/capabilities", {
      signal: controller.signal,
      cache: "no-store",
    }).then(({ recurrenceEnabled, dailyLimit: limit, nativeGifEnabled }) => {
      if (!controller.signal.aborted) setRecurrenceEnabledFor(recurrenceEnabled === true ? userId : null);
      if (!controller.signal.aborted) setGifEnabledFor(nativeGifEnabled === true ? userId : null);
      if (!controller.signal.aborted) setDailyLimit(limit ?? null);
    }).catch(() => {
      if (!controller.signal.aborted) setRecurrenceEnabledFor(null);
      if (!controller.signal.aborted) setGifEnabledFor(null);
    });
    return () => controller.abort();
  }, [loadGroups, loadTemplates, userId]);

  useEffect(() => {
    const closeHiddenPicker = () => {
      if (document.hidden) templateDialog.current?.close();
    };
    document.addEventListener("visibilitychange", closeHiddenPicker);
    return () => document.removeEventListener("visibilitychange", closeHiddenPicker);
  }, []);

  const country = COUNTRIES.find(({ id }) => id === countryId);
  const activeCsv = audienceMode === "csv" ? csv : null;
  const isDirectAudience = audienceMode === "numbers" || audienceMode === "csv";
  useEffect(() => {
    if (!userId || audienceMode !== "retarget") return;
    const controller = new AbortController();
    void loadSourceCampaigns(controller.signal);
    return () => controller.abort();
  }, [audienceMode, loadSourceCampaigns, userId]);
  const { numbers, invalid, duplicates } = useMemo(() => parseNumbers(
    activeCsv
      ? activeCsv.rows.map((row) => row[activeCsv.phoneCol] ?? "")
      : (audienceMode === "csv" ? singleColumnCsv : rawNumbers).split(/[\r\n,;]+/),
    country,
  ), [activeCsv, audienceMode, singleColumnCsv, rawNumbers, country]);
  const selectedGroup = groups.find((group) => group.id === groupId);
  const filterSpec = useMemo(() => {
    const tags = filterTags.split(",").map((t) => t.trim()).filter(Boolean);
    const spec: Record<string, unknown> = {};
    if (tags.length) spec[filterTagMode === "all" ? "tagsAll" : "tagsAny"] = tags;
    if (Number(filterActiveDays) > 0) spec.interactedWithinDays = Math.floor(Number(filterActiveDays));
    if (Number(filterQuietDays) > 0) spec.inactiveSinceDays = Math.floor(Number(filterQuietDays));
    return spec;
  }, [filterTags, filterTagMode, filterActiveDays, filterQuietDays]);
  const previewAudience = useMemo(() => {
    if (audienceMode === "all") return { allContacts: true };
    if (audienceMode === "group" && groupId) return { groupIds: [groupId] };
    if (audienceMode === "filter" && Object.keys(filterSpec).length) return { filterSpec };
    if (audienceMode === "retarget" && sourceCampaignId && retargetStates.length) {
      return { retarget: { campaignId: sourceCampaignId, states: retargetStates } };
    }
    return null;
  }, [audienceMode, groupId, filterSpec, sourceCampaignId, retargetStates]);
  const reachKey = previewAudience ? JSON.stringify(previewAudience) : null;
  const reach = audiencePreview?.key === reachKey ? audiencePreview : null;
  const audienceSize = isDirectAudience ? numbers.length
    : reach?.count ?? (audienceMode === "group" ? selectedGroup?.memberCount : 0) ?? 0;
  const usesRecordedOptIn = audienceMode === "all" || audienceMode === "retarget";
  useEffect(() => {
    setAudiencePreviewError(null);
    if (!previewAudience || !reachKey) return;
    const controller = new AbortController();
    const t = setTimeout(() => {
      api.post<{ count: number; excluded: number }>("/api/v1/campaigns/audience-preview", { audience: previewAudience }, { signal: controller.signal })
        .then((result) => { if (!controller.signal.aborted) setAudiencePreview({ key: reachKey, ...result }); })
        .catch(() => {
          if (controller.signal.aborted) return;
          setAudiencePreview(null);
          setAudiencePreviewError(reachKey);
        });
    }, 400);
    return () => { clearTimeout(t); controller.abort(); };
  }, [previewAudience, reachKey, previewAttempt]);
  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === templateId) ?? null,
    [templates, templateId],
  );
  const selectedTemplateB = useMemo(
    () => templates.find((template) => template.id === templateBId) ?? null,
    [templates, templateBId],
  );
  const templateQuery = templateSearch.trim().toLowerCase();
  const templateSearchWords = templateQuery.split(/\s+/).filter(Boolean);
  const templateMatches = templatePicker === null ? [] : templates.filter(({ id, name, category, language, bodyText }) =>
    (templatePicker !== "B" || id !== templateId) &&
    (!templateLanguage || language === templateLanguage) &&
    templateSearchWords.every((word) => `${name} ${category} ${language} ${languageName(language)} ${bodyText}`.toLowerCase().includes(word)),
  );
  const approvedLanguages = [...new Set(templates.map(({ language }) => language))]
    .sort((a, b) => languageName(a).localeCompare(languageName(b)));
  const previewTemplate =
    previewVariant === "B" && abEnabled ? selectedTemplateB : selectedTemplate;
  const headerKind = headerMediaKind(selectedTemplate?.headerType);
  const variantBKind = headerMediaKind(selectedTemplateB?.headerType);
  const previewKind = headerMediaKind(previewTemplate?.headerType);
  const isOffer = selectedTemplate?.templateType === "LIMITED_TIME_OFFER";
  const mayOverrideHeader = Boolean(headerKind && !isOffer && !abEnabled && (headerKind !== "gif" || nativeGifEnabled));
  const enteredHeaderUrl = headerMediaUrl.trim();
  const primaryHeaderUrl = publicMediaUrl(mayOverrideHeader && enteredHeaderUrl ? enteredHeaderUrl : selectedTemplate?.headerMediaUrl);
  const usesSavedHeader = Boolean(primaryHeaderUrl && (!enteredHeaderUrl || !mayOverrideHeader));
  const variantBHeaderUrl = publicMediaUrl(selectedTemplateB?.headerMediaUrl);
  const previewHeaderUrl = previewVariant === "B" && abEnabled ? variantBHeaderUrl : primaryHeaderUrl;
  const hasLocationA = selectedTemplate?.headerType?.toUpperCase() === "LOCATION";
  const hasLocationB = selectedTemplateB?.headerType?.toUpperCase() === "LOCATION";
  const headerLocationA = hasLocationA ? locationValues(locationA) : null;
  const headerLocationB = hasLocationB ? locationValues(locationB) : null;
  const previewLocation = previewVariant === "B" && abEnabled ? headerLocationB : headerLocationA;
  const csvColumns = activeCsv && !abEnabled ? activeCsv.headers.filter((_, i) => i !== activeCsv.phoneCol) : [];
  const variablesA = templateVariables(selectedTemplate);
  const variablesB = templateVariables(selectedTemplateB);
  const valueReady = (v: string | undefined, allowCsv: boolean) => {
    const t = v?.trim() ?? "";
    return Boolean(t) && t !== "{{contact.field:}}" &&
      (!t.startsWith("{{csv:") || (allowCsv && csvColumns.some((column) => t === `{{csv:${column}}}`)));
  };
  const valuesAComplete = variablesA.every((number, index) => number === index + 1 && valueReady(valuesA[number - 1], !abEnabled));
  const valuesBComplete = variablesB.every((number, index) => number === index + 1 && valueReady(valuesB[number - 1], false));
  const scheduleDate = parseLocalScheduleTime(scheduleAt);
  const scheduleValid = isFutureSchedule(scheduleDate, clock);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const isRecurring = sendMode === "schedule" && repeat;
  const interval = Number(repeatInterval);
  const intervalValid = Number.isInteger(interval) && interval >= 1 && interval <= 12;
  const cadenceUnit = { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" }[frequency];
  // "Until I stop it" previews the first 5 runs; the server books one run at a time (ADR-086).
  const runsCap = repeatEnd === "date" ? MAX_REPEAT_RUNS : repeatEnd === "forever" ? 5 : Number(repeatRuns);
  const untilValid = repeatEnd !== "date" || (/^\d{4}-\d{2}-\d{2}$/.test(repeatUntil) && repeatUntil > scheduleAt.slice(0, 10));
  const capValid = Number.isInteger(runsCap) && runsCap >= MIN_REPEAT_RUNS && runsCap <= MAX_REPEAT_RUNS;
  const scheduledRuns = isRecurring && scheduleValid && capValid && untilValid && intervalValid
    ? repeatDates(scheduleAt, frequency, interval, runsCap, repeatEnd === "date" ? repeatUntil : undefined) : [];
  const totalRuns = scheduledRuns.length;
  const repeatRunsValid = capValid && untilValid && totalRuns >= MIN_REPEAT_RUNS;
  const hasSkippedRunTime = scheduledRuns.includes(null);
  const nextAudienceCheck = {
    group: "Current group membership and recipient eligibility are checked before each run.",
    filter: "Contact filters and recipient eligibility are checked before each run.",
    all: "Recorded WhatsApp opt-in is checked against the current contacts before each run.",
    retarget: "Each run uses the saved retargeting audience and checks WhatsApp opt-in again.",
    csv: "Each run uses the same list and checks recipient eligibility again before sending.",
    numbers: "Each run uses the same list and checks recipient eligibility again before sending.",
  }[audienceMode];

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setFileError(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setFileError("Choose a CSV under 4 MB.");
      return;
    }
    setFileLoading(true);
    try {
      const contents = await file.text();
      const rows = parseCsv(contents);
      if (rows.length && rows.some((r) => r.length > 1)) {
        // Several columns: first row is the header; guess the phone column.
        const headers = rows[0].map((h, i) => h || `Column ${i + 1}`);
        const guess = headers.findIndex((header) => PHONE_COLUMN_NAME.test(header));
        setCsv({ headers, phoneCol: guess >= 0 ? guess : 0, rows: rows.slice(1) });
        setSingleColumnCsv("");
      } else {
        setCsv(null);
        setSingleColumnCsv(contents);
      }
      setFileName(file.name);
    } catch {
      setFileError("The file could not be read. Try again or paste the numbers.");
    } finally {
      setFileLoading(false);
    }
  }

  async function uploadHeader(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !headerKind || !mayOverrideHeader || headerMediaUploading) return;
    setHeaderMediaError(null);
    if (headerKind === "gif" && (file.type !== "video/mp4" || file.size === 0 || file.size > MAX_GIF_UPLOAD_BYTES)) {
      setHeaderMediaError("Upload a non-empty MP4 up to 3.5 MB for the GIF header.");
      return;
    }
    if (file.size > MAX_HEADER_UPLOAD_BYTES) {
      setHeaderMediaError("Upload a file up to 20 MB or paste a public HTTPS link.");
      return;
    }
    const issues = headerKind === "gif" ? [] : validateMediaUpload(headerKind, file.type, file.size);
    if (issues.length > 0) { setHeaderMediaError(issues.join(" ")); return; }
    setHeaderMediaUploading(true);
    try {
      const uploaded = await (headerKind === "gif" ? uploadCampaignGif(file) : uploadInboxMedia(file, headerKind));
      if (!publicMediaUrl(uploaded.url)) {
        setHeaderMediaError("This upload does not have a public HTTPS URL. Paste a public HTTPS link instead.");
        return;
      }
      setHeaderMediaUrl(uploaded.url);
      setHeaderMediaName(file.name);
    } catch (error) {
      setHeaderMediaError(error instanceof ApiClientError ? error.message : "Could not upload the header file.");
    } finally {
      setHeaderMediaUploading(false);
    }
  }


  const usesCsvValues = valuesA.some((v) => v?.startsWith("{{csv:"));
  const audienceValid = isDirectAudience
    ? !fileLoading && numbers.length > 0 && numbers.length <= MAX_RECIPIENTS && (!usesCsvValues || numbers.length <= MAX_PERSONAL_ROWS)
    : audienceMode === "group" ? groupState === "ready" && audienceSize > 0
    : (reach?.count ?? 0) > 0;
  const offerNeedsEnd = isOffer && selectedTemplate?.offer?.hasExpiration !== false;
  const offerHasCoupon = isOffer && (selectedTemplate?.buttons ?? []).some((b) => b.type === "COPY_CODE");
  const offerEndMs = offerEnds ? new Date(offerEnds).getTime() : NaN;
  const firstSendMs = sendMode === "schedule" && scheduleDate ? scheduleDate.getTime() : clock;
  const offerValidAt = (sendTime: number) => !isOffer || (!abEnabled &&
    (!offerNeedsEnd || (Number.isFinite(offerEndMs) && offerEndMs > sendTime + 60_000)) &&
    (!offerHasCoupon || /^[A-Za-z0-9_-]{1,15}$/.test(offerCoupon.trim())));
  const messageReady = templateState === "ready" && Boolean(selectedTemplate) && valuesAComplete && !headerMediaUploading &&
    (!headerKind || Boolean(primaryHeaderUrl)) && (headerKind !== "gif" || nativeGifEnabled) && (!hasLocationA || Boolean(headerLocationA)) &&
    (!abEnabled || (audienceSize >= 2 && Boolean(selectedTemplateB) && valuesBComplete && templateBId !== templateId &&
      (!variantBKind || Boolean(variantBHeaderUrl)) && (variantBKind !== "gif" || nativeGifEnabled) && (!hasLocationB || Boolean(headerLocationB))));
  const stepValid = [
    name.trim().length > 0 && (sendMode !== "schedule" || scheduleValid) && (!isRecurring || (recurrenceEnabled && repeatRunsValid && !hasSkippedRunTime)),
    audienceValid,
    messageReady && (!isOffer || (!isRecurring && offerValidAt(firstSendMs))),
    confirmed,
  ];
  const canContinue = stepValid[step];
  const canSaveDraft = name.trim().length > 0 && audienceValid && messageReady && offerValidAt(clock);

  function openTemplatePicker(variant: TemplateVariant) {
    setTemplateSearch("");
    setTemplateLanguage("");
    setTemplatePicker(variant);
    templateDialog.current?.showModal();
    templateSearchInput.current?.focus();
  }

  /** Another language of the same template keeps the values already filled in. */
  function switchLanguage(id: string, variant: TemplateVariant) {
    if (variant === "B") setTemplateBId(id);
    else {
      setTemplateId(id);
      if (id === templateBId) { setTemplateBId(""); setValuesB([]); setLocationB(EMPTY_LOCATION); }
    }
    setPreviewVariant(variant);
  }

  function selectTemplate(id: string) {
    if (templatePicker === "B") {
      if (id !== templateBId) {
        setTemplateBId(id);
        setValuesB([]);
        setLocationB(EMPTY_LOCATION);
      }
      setPreviewVariant("B");
    } else {
      if (id !== templateId) {
        setTemplateId(id);
        setValuesA([]);
        setHeaderMediaUrl("");
        setHeaderMediaError(null);
        setHeaderMediaName(null);
        setLocationA(EMPTY_LOCATION);
        if (id === templateBId) { setTemplateBId(""); setValuesB([]); setLocationB(EMPTY_LOCATION); }
      }
      setPreviewVariant("A");
    }
    templateDialog.current?.close();
  }

  function goToStep(next: number) {
    setConfirmed(false);
    setErr(null);
    setStep(next);
    setLastVisitedStep(Math.max(lastVisitedStep, next));
    requestAnimationFrame(() => activeHeading.current?.focus());
  }

  async function submit(mode: "draft" | "dispatch") {
    if (submission.current || savedDraft) return;
    if (mode === "draft" && (!canSaveDraft || !offerValidAt(Date.now()))) return;
    let scheduledFor: string | undefined;
    if (mode === "dispatch" && sendMode === "schedule") {
      if (!isFutureSchedule(scheduleDate)) {
        goToStep(0);
        setErr("Choose a valid date and time in the future.");
        return;
      }
      scheduledFor = scheduleDate.toISOString();
    }

    if (mode === "dispatch" && !stepValid.every(Boolean)) return;
    const saveRecurrence = mode === "dispatch" && isRecurring;
    submission.current = true;
    setSubmissionMode(mode);
    setErr(null);
    let draftCreated = false;
    let finished = false;
    try {
      const audience: Record<string, unknown> = isDirectAudience ? { numbers } : { ...previewAudience };
      // Values taken from CSV columns become per-number values; the shared
      // value at that position is a "-" placeholder.
      let bodyParamsA = variablesA.map((number) => valuesA[number - 1].trim());
      if (activeCsv && bodyParamsA.some((v) => v.startsWith("{{csv:"))) {
        const colIndex = (v: string) => activeCsv.headers.indexOf(v.slice(6, -2));
        const recipientParams: Record<string, string[]> = {};
        for (const row of activeCsv.rows) {
          const digits = normalizeNumber(row[activeCsv.phoneCol] ?? "", country)?.replace(/^\+/, "");
          if (!digits || Object.hasOwn(recipientParams, digits)) continue;
          recipientParams[digits] = bodyParamsA.map((v) => (v.startsWith("{{csv:") ? (row[colIndex(v)] ?? "").slice(0, 1024) : ""));
        }
        audience.recipientParams = recipientParams;
        bodyParamsA = bodyParamsA.map((v) => (v.startsWith("{{csv:") ? "-" : v));
      }
      let dispatchPath: string;
      if (abEnabled) {
        const experiment = await api.post<{ variants: Array<{ id: string }> }>("/api/v1/campaigns/experiments", {
          name: name.trim(),
          templateAId: templateId,
          templateBId,
          bodyParamsA: variablesA.map((number) => valuesA[number - 1].trim()),
          bodyParamsB: variablesB.map((number) => valuesB[number - 1].trim()),
          ...(headerLocationA && { headerLocationA }),
          ...(headerLocationB && { headerLocationB }),
          allocationA,
          audience,
          scheduledFor,
          showInInbox,
        });
        draftCreated = true;
        const variant = experiment.variants[0];
        if (!variant) throw new Error("The experiment was saved, but no variant was returned.");
        dispatchPath = `/api/v1/campaigns/${variant.id}/experiment/send`;
      } else {
        const created = await api.post<{ id: string }>("/api/v1/campaigns", {
          name: name.trim(),
          type: "BROADCAST",
          templateId,
          audience: { ...audience, bodyParams: bodyParamsA },
          scheduledFor,
          ...(!saveRecurrence && retryAfterHours !== 24 ? { retryAfterHours } : {}),
          ...(mayOverrideHeader && enteredHeaderUrl && primaryHeaderUrl ? { headerMediaUrl: primaryHeaderUrl } : {}),
          ...(headerLocationA && { headerLocation: headerLocationA }),
          ...(isOffer ? { offer: { expiresAt: offerNeedsEnd ? new Date(offerEnds).toISOString() : undefined, couponCode: offerHasCoupon ? offerCoupon.trim() : undefined } } : {}),
          ...(saveRecurrence ? { recurrence: {
            frequency, timeZone, ...(interval > 1 ? { interval } : {}),
            ...(repeatEnd === "forever" ? { forever: true } : {
              totalRuns: repeatEnd === "date" ? MAX_REPEAT_RUNS : totalRuns,
              ...(repeatEnd === "date" ? { until: repeatUntil } : {}),
            }),
          } } : {}),
          showInInbox,
        });
        draftCreated = true;
        dispatchPath = `/api/v1/campaigns/${created.id}/send`;
      }
      if (mode === "dispatch" && sendMode === "now") await api.post(dispatchPath, {});
      router.push(CAMPAIGNS_PATH);
      finished = true;
    } catch (error) {
      setSavedDraft(draftCreated);
      setErr(error instanceof ApiClientError ? error.message : "The broadcast could not be submitted.");
    } finally {
      if (!finished) {
        setSubmissionMode(null);
        submission.current = false;
      }
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }
  const canCreateTemplate = permissions.includes(Permissions.TEMPLATE_SUBMIT) &&
    (!access || access.permissions.includes(Permissions.TEMPLATE_SUBMIT));

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Link href={CAMPAIGNS_PATH} aria-disabled={busy || undefined} onClick={(event) => { if (busy) event.preventDefault(); }} className="mb-3 inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-[var(--nx-muted)] hover:text-[var(--ag-green-strong)] focus-visible:outline-[var(--ag-green-strong)] aria-disabled:cursor-default aria-disabled:opacity-50">
            <ArrowLeft size={16} aria-hidden="true" />
            Back to campaigns
          </Link>
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-[var(--nx-text)]">New campaign</h1>
          <p className="mt-1 max-w-[45ch] break-words text-sm text-[var(--nx-muted)]">{name.trim() || "Untitled campaign"}</p>
        </div>
        <output aria-label="Recipients" className="inline-flex items-center gap-2 rounded-full border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-1.5 text-sm text-[var(--nx-muted)]">
          <Users size={16} aria-hidden="true" />
          <span><strong className="font-semibold tabular-nums text-[var(--nx-text)]">{audienceSize.toLocaleString()}</strong> {audienceSize === 1 ? "recipient" : "recipients"}</span>
        </output>
      </header>

      {err && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {savedDraft && <p className="mb-1 font-semibold">The draft is saved. Check Campaigns before sending again.</p>}
          <p>{err}</p>
          {savedDraft && <Link href={CAMPAIGNS_PATH} className="mt-2 inline-block font-semibold underline">Open campaigns</Link>}
        </div>
      )}

      <ol aria-label="Campaign steps" className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((label, index) => (
          <li key={label}>
            <button type="button" disabled={index > lastVisitedStep || !stepValid.slice(0, index).every(Boolean) || busy || savedDraft}
              aria-label={label}
              aria-describedby={`broadcast-step-description-${index}`}
              aria-current={index === step ? "step" : undefined}
              onClick={() => goToStep(index)}
              className={`flex min-h-[4.25rem] w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition-colors focus-visible:outline-[var(--ag-green-strong)] sm:gap-3 ${index === step ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] enabled:hover:bg-[var(--nx-surface-raised)]"} disabled:cursor-default`}>
              <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full text-xs ${index <= step ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>{index < step && stepValid[index] ? <Check size={15} /> : index + 1}</span>
              <span className="min-w-0">
                <span className="block">{label}</span>
                <span id={`broadcast-step-description-${index}`} className="mt-0.5 block text-xs font-normal leading-tight text-[var(--nx-muted)]">{STEP_DESCRIPTIONS[index]}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>

      <div className={`grid gap-5 ${step >= 2 ? "lg:grid-cols-[minmax(0,1fr)_minmax(15rem,20rem)]" : ""}`}>
        <section aria-labelledby="broadcast-step" className="min-w-0 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm sm:p-6">
          <h2 ref={activeHeading} id="broadcast-step" tabIndex={-1} className="text-lg font-semibold tracking-tight text-[var(--nx-text)] outline-none">{STEPS[step]}</h2>
          <fieldset disabled={busy || savedDraft} className="mt-4 min-w-0 space-y-4">
            {step === 0 && (
              <>
                <label className="block text-sm font-semibold text-[var(--nx-text)]">
                  Campaign name
                  <input required value={name} maxLength={120} onChange={(event) => setName(event.target.value)} className="nx-input mt-1.5 min-h-11" placeholder="e.g. December appointment offer" />
                </label>
                <fieldset className="min-w-0 space-y-2">
                  <legend className="mb-2 text-sm font-semibold text-[var(--nx-text)]">When should it go out?</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {TIMING_OPTIONS.map(({ value, label, description, icon: Icon }) => (
                      <label key={value} className={CHOICE_CARD}>
                        <Icon size={20} className="shrink-0 text-[var(--ag-green-strong)]" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span id={`broadcast-timing-${value}`} className="block">{label}</span>
                          <span className="mt-0.5 block text-xs font-normal text-[var(--nx-muted)]">{description}</span>
                        </span>
                        <input type="radio" name="broadcast-timing" aria-labelledby={`broadcast-timing-${value}`} checked={sendMode === value} onChange={() => {
                          setSendMode(value);
                          if (value !== "schedule") setRepeat(false);
                        }} className="size-5 shrink-0 accent-[#0b8560]" />
                      </label>
                    ))}
                  </div>
              {sendMode === "schedule" && (
                <div className="mt-3">
                  <label className="block text-sm font-medium text-slate-700" htmlFor="broadcast-schedule">
                    Date and time
                  </label>
                  <input
                    id="broadcast-schedule"
                    type="datetime-local"
                    value={scheduleAt}
                    aria-describedby="broadcast-schedule-hint"
                    aria-invalid={Boolean(scheduleAt) && !scheduleValid}
                    onChange={(event) => {
                      setScheduleAt(event.target.value);
                      setErr(null);
                    }}
                    className="nx-input mt-1 min-h-11"
                  />
                  <p id="broadcast-schedule-hint" className="mt-2 text-xs text-slate-600">
                    Times use your browser time zone ({timeZone}).
                  </p>
                  {scheduleValid && scheduleDate && (
                    <p className="mt-1 text-xs font-medium text-slate-700">
                      Scheduled for {formatScheduleTime(scheduleDate)}.
                    </p>
                  )}
                  {scheduleAt && !scheduleValid && (
                    <p className="mt-1 text-xs text-rose-700">Choose a valid date and time in the future.</p>
                  )}
                  {recurrenceEnabled && <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
                      <input type="checkbox" checked={repeat} onChange={(event) => {
                        const enabled = event.target.checked;
                        setRepeat(enabled);
                        if (enabled) {
                          setAbEnabled(false);
                          setPreviewVariant("A");
                        }
                      }} className="size-5 shrink-0 accent-[#0b8560]" />
                      Repeat this broadcast
                    </label>
                    {isRecurring && (
                      <>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="block text-sm font-medium text-slate-700">
                            Repeat frequency
                            <select value={frequency} onChange={(event) => setFrequency(event.target.value as RepeatFrequency)} className="nx-input mt-1 min-h-11">
                              {Object.entries(REPEAT_FREQUENCIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                            </select>
                          </label>
                          <label className="block text-sm font-medium text-slate-700">
                            Repeat every ({cadenceUnit}s)
                            <input type="number" min={1} max={12} step={1} required value={repeatInterval} aria-invalid={!intervalValid} onChange={(event) => setRepeatInterval(event.target.value)} className="nx-input mt-1 min-h-11" />
                          </label>
                          <label className="block text-sm font-medium text-slate-700">
                            Stop
                            <select value={repeatEnd} onChange={(e) => setRepeatEnd(e.target.value === "date" ? "date" : e.target.value === "forever" ? "forever" : "runs")} className="nx-input mt-1 min-h-11">
                              <option value="runs">After a number of runs</option>
                              <option value="date">On a date</option>
                              <option value="forever">Until I stop it</option>
                            </select>
                          </label>
                          {repeatEnd === "forever" ? null : repeatEnd === "date" ? (
                            <label className="block text-sm font-medium text-slate-700">
                              Last date
                              <input type="date" value={repeatUntil} min={scheduleAt.slice(0, 10)} onChange={(e) => setRepeatUntil(e.target.value)} className="nx-input mt-1 min-h-11" />
                            </label>
                          ) : (
                          <label className="block text-sm font-medium text-slate-700">
                            Total runs
                            <input
                              type="number"
                              min={MIN_REPEAT_RUNS}
                              max={MAX_REPEAT_RUNS}
                              step={1}
                              required
                              value={repeatRuns}
                              onChange={(event) => setRepeatRuns(event.target.value)}
                              aria-describedby="broadcast-repeat-hint"
                              aria-invalid={Boolean(repeatRuns) && !repeatRunsValid}
                              className="nx-input mt-1 min-h-11"
                            />
                          </label>
                          )}
                        </div>
                        <p id="broadcast-repeat-hint" className="text-xs text-slate-600">
                          {repeatEnd === "forever"
                            ? "Keeps sending until you stop the series. The next run is booked after each send, and each run counts toward your campaign allowance."
                            : `Up to ${MAX_REPEAT_RUNS} runs, including the first send. Each run counts toward your campaign allowance.`}
                        </p>
                        {scheduledRuns.length > 0 && (
                          <p className="text-xs text-slate-600">
                            {repeatEnd === "forever" ? "Repeats until you stop it" : `${totalRuns} runs`}. Next: {scheduledRuns.slice(0, 5).filter(Boolean).map((d) => d!.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })).join(" · ")}{totalRuns > 5 || repeatEnd === "forever" ? " …" : ""}
                          </p>
                        )}
                        {repeatEnd === "date" && repeatUntil && totalRuns < MIN_REPEAT_RUNS && (
                          <p role="alert" className="text-xs text-rose-700">This end date leaves fewer than two sends.</p>
                        )}
                        {hasSkippedRunTime && (
                          <p role="alert" className="text-xs text-rose-700">
                            A run lands at a time skipped by daylight saving. Choose a different time.
                          </p>
                        )}
                      </>
                    )}
                  </div>}
                </div>
              )}
                </fieldset>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3.5 py-3 text-sm text-[var(--nx-text)]">
                  <input type="checkbox" checked={showInInbox} onChange={(e) => setShowInInbox(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[#0b8560]" />
                  <span>
                    <span className="block font-semibold">Show these messages in Inbox</span>
                    <span className="mt-0.5 block text-xs text-[var(--nx-muted)]">When off, campaign messages stay out of Inbox threads. Customer replies still appear.</span>
                  </span>
                </label>
              </>
            )}

            {step === 1 && (
              <>
                <p className="text-sm text-slate-600">Choose recipients who agreed to receive WhatsApp messages from your business. Contacts who opted out are skipped.</p>
                {isRecurring && <p className="text-sm text-slate-600">{nextAudienceCheck}</p>}
                <fieldset className="grid min-w-0 gap-2 sm:grid-cols-2">
                  <legend className="mb-2 text-sm font-semibold text-[var(--nx-text)]">Audience source</legend>
                  {AUDIENCE_SOURCES.map(({ value, label, icon: Icon }) => (
                    <label key={value} className={CHOICE_CARD}>
                      <Icon size={18} className="shrink-0 text-[var(--ag-green-strong)]" aria-hidden="true" />
                      <span className="min-w-0 flex-1">{label}</span>
                      <input type="radio" name="broadcast-audience" checked={audienceMode === value} onChange={() => setAudienceMode(value)} className="size-5 shrink-0 accent-[#0b8560]" />
                    </label>
                  ))}
                </fieldset>
                {!isDirectAudience && reach && (
                  <p role="status" className="rounded-md bg-slate-50 p-2 text-sm text-slate-700">
                    <strong>{reach.count.toLocaleString()}</strong> eligible {reach.count === 1 ? "recipient" : "recipients"}{reach.excluded > 0 ? ` · ${reach.excluded.toLocaleString()} excluded` : ""}
                  </p>
                )}
                {usesRecordedOptIn && previewAudience && !reach && audiencePreviewError !== reachKey && (
                  <p role="status" className="text-sm text-[var(--nx-muted)]">Checking eligible recipients…</p>
                )}
                {usesRecordedOptIn && reachKey && audiencePreviewError === reachKey && (
                  <p role="alert" className="text-sm text-red-700">Could not check eligible recipients. <button type="button" onClick={() => setPreviewAttempt((attempt) => attempt + 1)} className="font-semibold underline">Try again</button></p>
                )}
                {dailyLimit !== null && audienceSize > dailyLimit && (
                  <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">
                    Your number can start about {dailyLimit.toLocaleString()} new conversations a day, and this audience is {audienceSize.toLocaleString()}. Meta may stop the rest — split the send or schedule it over several days.
                  </p>
                )}
                {audienceMode === "all" ? (
                  <p className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm text-[var(--nx-muted)]">Includes reachable WhatsApp contacts in this workspace with recorded opt-in.</p>
                ) : audienceMode === "retarget" ? (
                  <div className="space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
                    {sourceCampaignState === "loading" ? <p role="status" className="text-sm text-[var(--nx-muted)]">Loading past campaigns…</p>
                      : sourceCampaignState === "error" ? <p role="alert" className="text-sm text-red-700">Could not load past campaigns. <button type="button" onClick={() => void loadSourceCampaigns()} className="font-semibold underline">Try again</button></p>
                      : sourceCampaigns.length > 0 ? (
                        <>
                          <label className="block text-sm font-semibold text-[var(--nx-text)]">
                            Source campaign
                            <select value={sourceCampaignId} onChange={(event) => setSourceCampaignId(event.target.value)} className="nx-input mt-1 min-h-11">
                              <option value="">Choose a campaign</option>
                              {sourceCampaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}
                            </select>
                          </label>
                          {sourceCampaignId && <fieldset>
                            <legend className="mb-2 text-sm font-semibold text-[var(--nx-text)]">Recipient activity</legend>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {RETARGET_STATES.map(({ value, label }) => (
                                <label key={value} className="flex cursor-pointer items-center gap-2 text-sm text-[var(--nx-text)]">
                                  <input type="checkbox" checked={retargetStates.includes(value)} onChange={(event) => {
                                    const checked = event.target.checked;
                                    setRetargetStates((current) => checked ? [...current, value] : current.filter((state) => state !== value));
                                  }} className="size-5 shrink-0 accent-[#0b8560]" />
                                  {label}
                                </label>
                              ))}
                            </div>
                            <p className="mt-2 text-xs text-[var(--nx-muted)]">Matches any selected activity. Only contacts with recorded WhatsApp opt-in are included.</p>
                          </fieldset>}
                        </>
                      ) : <p className="text-sm text-[var(--nx-muted)]">Campaigns appear here after they start sending.</p>}
                  </div>
                ) : audienceMode === "filter" ? (
                  <div className="space-y-3 rounded-lg border border-slate-200 p-3">
                    <p className="text-xs text-slate-600">Contacts are matched again before every send, so a repeating broadcast always reaches the current list.</p>
                    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                      <label className="block text-sm font-medium text-slate-700">Tags (comma)
                        <input value={filterTags} onChange={(e) => setFilterTags(e.target.value)} placeholder="vip, mumbai" className="nx-input mt-1 min-h-10" />
                      </label>
                      <label className="block text-sm font-medium text-slate-700">Match
                        <select value={filterTagMode} onChange={(e) => setFilterTagMode(e.target.value === "all" ? "all" : "any")} className="nx-input mt-1 min-h-10">
                          <option value="any">Any of these tags</option><option value="all">All of these tags</option>
                        </select>
                      </label>
                      <label className="block text-sm font-medium text-slate-700">Chatted in the last … days
                        <input type="number" min={1} max={3650} value={filterActiveDays} onChange={(e) => setFilterActiveDays(e.target.value)} className="nx-input mt-1 min-h-10" />
                      </label>
                      <label className="block text-sm font-medium text-slate-700">Quiet for at least … days
                        <input type="number" min={1} max={3650} value={filterQuietDays} onChange={(e) => setFilterQuietDays(e.target.value)} className="nx-input mt-1 min-h-10" />
                      </label>
                    </div>
                    {Object.keys(filterSpec).length === 0 && <p className="text-xs text-slate-500">Add at least one rule.</p>}
                  </div>
                ) : audienceMode === "group" ? (
                  <div>
                    {groupState === "loading" ? <p role="status" className="text-sm text-slate-600">Loading contact groups…</p>
                      : groupState === "error" ? <p role="alert" className="text-sm text-red-700">Contact groups could not be loaded. <button type="button" onClick={() => void loadGroups()} className="underline">Try again</button></p>
                      : groups.length ? (
                        <div>
                          <label htmlFor="broadcast-contact-group" className="block text-sm font-semibold text-slate-700">Contact group</label>
                          <select id="broadcast-contact-group" value={groupId} onChange={(event) => setGroupId(event.target.value)} className="nx-workspace-field nx-workspace-select mt-1.5 min-h-12 w-full text-base">
                            <option value="">Select a group</option>
                            {groups.map((group) => <option key={group.id} value={group.id} disabled={!group.memberCount}>{group.name} · {group.memberCount.toLocaleString()} contacts</option>)}
                          </select>
                        </div>
                      ) : <p className="text-sm text-[var(--nx-muted)]">You have no contact groups yet.</p>}
                    {selectedGroup && <p className="mt-2 text-xs text-slate-600">This count includes all group members. Eligibility is checked before sending.</p>}
                    <Link href="/contact-groups" className={`nx-workspace-button mt-3 min-h-10 ${groupState === "ready" && !groups.length ? "nx-workspace-button-primary" : ""}`}>Manage contact groups</Link>
                  </div>
                ) : (
                  <>
                    <label className="block text-sm font-semibold text-[var(--nx-text)]">
                      Country code for local numbers
                      <select value={countryId} onChange={(event) => setCountryId(event.target.value)} className="nx-input mt-1 min-h-11">
                        <option value="">Numbers already include a country code</option>
                        {COUNTRIES.map(({ id, name, code }) => <option key={id} value={id}>{name} (+{code})</option>)}
                      </select>
                    </label>
                    {audienceMode === "numbers" ? (
                      <>
                        <label className="block text-sm font-semibold text-[var(--nx-text)]">
                          Recipient phone numbers
                          <textarea rows={5} value={rawNumbers} onChange={(event) => setRawNumbers(event.target.value)}
                            aria-describedby="broadcast-numbers-hint" placeholder={"+919812345678\n+15551234567"} className="nx-input mt-1 w-full py-2 font-mono" />
                        </label>
                        <p id="broadcast-numbers-hint" className="text-xs text-[var(--nx-muted)]">{country ? `Adds +${country.code} to local numbers. Start an international number with + or 00.` : "Include each country code. Separate numbers with a new line or comma."}</p>
                      </>
                    ) : (
                      <>
                        <section aria-labelledby="broadcast-csv-title" className="rounded-xl border border-dashed border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] p-4">
                          <div className="flex items-start gap-3">
                            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]">
                              <FileSpreadsheet size={18} aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <h3 id="broadcast-csv-title" className="text-sm font-semibold text-[var(--nx-text)]">Upload recipients</h3>
                              <p id="broadcast-csv-hint" className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">
                                Use a phone number column. Add columns like name and city to personalize messages. Replace the sample rows with contacts who have opted in.
                              </p>
                            </div>
                          </div>
                          <input ref={csvInput} type="file" aria-label="Choose CSV file" accept=".csv,text/csv,text/plain"
                            onChange={(event) => void onFile(event)} disabled={fileLoading} hidden />
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" onClick={() => csvInput.current?.click()} disabled={fileLoading}
                              aria-describedby="broadcast-csv-hint" className="nx-workspace-button nx-workspace-button-primary min-h-10">
                              <Upload size={16} aria-hidden="true" /> Choose CSV file
                            </button>
                            <a href="/samples/campaign-audience-sample.csv" download="campaign-audience-sample.csv" className="nx-workspace-button min-h-10">
                              <Download size={16} aria-hidden="true" /> Download sample CSV
                            </a>
                          </div>
                        </section>
                        {fileLoading && <p role="status" className="text-sm text-[var(--nx-muted)]">Reading file…</p>}
                        {fileError && <p role="alert" className="text-sm text-red-700">{fileError}</p>}
                        {fileName && <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]">
                          <p>Loaded {fileName}{activeCsv ? ` · ${activeCsv.rows.length.toLocaleString()} rows, ${activeCsv.headers.length} columns` : ""}</p>
                          <button type="button" onClick={() => { setCsv(null); setSingleColumnCsv(""); setFileName(null); setFileError(null); }} className="font-semibold text-[var(--ag-green-strong)] underline">Remove file</button>
                        </div>}
                        {activeCsv && (
                          <div className="rounded-xl border border-[var(--nx-border)] p-3 text-sm">
                            <label className="block font-medium text-[var(--nx-text)]">Phone number column
                              <select value={activeCsv.phoneCol} onChange={(event) => setCsv({ ...activeCsv, phoneCol: Number(event.target.value) })} className="nx-input mt-1 min-h-10">
                                {activeCsv.headers.map((header, index) => <option key={index} value={index}>{header}</option>)}
                              </select>
                            </label>
                            <p className="mt-2 text-xs text-[var(--nx-muted)]">Other columns ({activeCsv.headers.filter((_, index) => index !== activeCsv.phoneCol).join(", ") || "none"}) can fill template values on the Message step.</p>
                          </div>
                        )}
                      </>
                    )}
                    {usesCsvValues && numbers.length > MAX_PERSONAL_ROWS && <p role="alert" className="text-sm text-red-700">Personal values from a file work for up to {MAX_PERSONAL_ROWS.toLocaleString()} rows.</p>}
                    <p role="status" className="text-sm font-medium text-slate-700">
                      {numbers.length.toLocaleString()} unique {numbers.length === 1 ? "number" : "numbers"}
                      {duplicates > 0 && ` · ${duplicates.toLocaleString()} ${duplicates === 1 ? "duplicate" : "duplicates"} removed`}
                      {invalid > 0 && ` · ${invalid.toLocaleString()} invalid ${invalid === 1 ? "entry" : "entries"} skipped`}
                    </p>
                    {numbers.length > MAX_RECIPIENTS && <p role="alert" className="text-sm text-red-700">Use at most 100,000 numbers per broadcast.</p>}
                  </>
                )}
              </>
            )}

            {step === 2 && (
              <>
                {templateState === "loading" ? <p role="status" className="text-sm text-slate-600">Loading approved templates…</p>
                  : templateState === "error" ? <p role="alert" className="text-sm text-red-700">Templates could not be loaded. <button type="button" onClick={() => void loadTemplates()} className="underline">Try again</button></p>
                  : templates.length ? (
                    <>
                      <div>
                        <p id="broadcast-primary-template-label" className="mb-1.5 text-sm font-semibold text-[var(--nx-text)]">Template</p>
                        <button type="button" disabled={headerMediaUploading} aria-haspopup="dialog" aria-controls="broadcast-template-picker" aria-labelledby="broadcast-primary-template-label broadcast-primary-template-value" onClick={() => openTemplatePicker("A")}
                          className="nx-input flex min-h-10 w-full min-w-0 items-center justify-between gap-3 text-left hover:border-[var(--nx-border-strong)]">
                          <span id="broadcast-primary-template-value" className="min-w-0 truncate">{selectedTemplate?.name ?? "Pick an approved template"}</span>
                          <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-[var(--nx-muted)]" />
                        </button>
                      </div>
                      {selectedTemplate && <TemplateLanguage key={selectedTemplate.name} template={selectedTemplate} versions={templateVersions} canAdd={canAddLanguage}
                        onSelect={(id) => switchLanguage(id, "A")} onAdded={(version) => setTemplateVersions((current) => [version, ...current])} />}
                      {headerKind && (
                        <div className="space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                          <div>
                            <p className="text-sm font-semibold capitalize text-[var(--nx-text)]">Campaign header · {headerKind === "gif" ? "GIF" : headerKind}</p>
                            <p className="mt-1 text-xs text-[var(--nx-muted)]">{headerKind === "gif" ? "GIF headers use an MP4 up to 3.5 MB and require Meta Marketing Messages." : "This file is what recipients will see above the message."}</p>
                          </div>
                          {headerKind === "gif" && !nativeGifEnabled && <p role="status" className="text-sm text-[var(--nx-muted)]">Connect an eligible WhatsApp number to Meta Marketing Messages to use this GIF template.</p>}
                          {mayOverrideHeader ? (
                            <>
                              <label className="block text-sm text-[var(--nx-text)]">
                                Use a public HTTPS link
                                <input type="url" value={headerMediaUrl} maxLength={2000} onChange={(event) => {
                                  setHeaderMediaUrl(event.target.value);
                                  setHeaderMediaName(null);
                                  setHeaderMediaError(null);
                                }} disabled={headerMediaUploading} placeholder="https://" className="nx-workspace-field mt-1 min-h-10 w-full focus-visible:[outline-color:var(--ag-green-strong)] focus-visible:outline-2 focus-visible:-outline-offset-2" aria-invalid={Boolean(enteredHeaderUrl && !primaryHeaderUrl)} />
                              </label>
                              <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 text-sm font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] focus-within:outline focus-within:outline-2 focus-within:outline-[var(--ag-green-strong)] has-[:disabled]:cursor-default has-[:disabled]:opacity-50">
                                <Upload size={16} aria-hidden="true" /> Upload campaign {headerKind === "gif" ? "GIF MP4" : headerKind}
                                <input type="file" accept={headerKind === "gif" ? "video/mp4" : WA_MEDIA[headerKind].mime.join(",")} onChange={(event) => void uploadHeader(event)} disabled={headerMediaUploading} className="sr-only" />
                              </label>
                              {headerMediaUploading && <p role="status" className="text-sm text-[var(--nx-muted)]">Uploading header…</p>}
                              {headerMediaName && <p role="status" className="text-sm text-[var(--nx-text)]">Uploaded {headerMediaName}</p>}
                              {headerMediaError && <p role="alert" className="text-sm text-red-600">{headerMediaError}</p>}
                            </>
                          ) : null}
                          {usesSavedHeader && <p className="text-xs text-[var(--nx-muted)]">The saved template file will be sent unless you replace it here.</p>}
                          {!primaryHeaderUrl && (headerKind !== "gif" || nativeGifEnabled) && <p role="status" className="text-xs text-[var(--nx-muted)]">{mayOverrideHeader ? "Upload a campaign file or enter a public HTTPS link before continuing." : "This template needs a saved public HTTPS header file."}</p>}
                        </div>
                      )}
                      {hasLocationA && <CampaignLocationFields value={locationA} onChange={setLocationA} variant={abEnabled ? "A" : undefined} />}
                      <TemplateVariableFields variables={variablesA} values={valuesA} onChange={setValuesA} csvColumns={csvColumns} />
                      {isOffer && (
                        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                          <p className="text-sm font-semibold text-slate-900">Limited-time offer: {selectedTemplate?.offer?.text}</p>
                          {offerNeedsEnd && (
                            <label className="block text-xs font-semibold text-slate-600">
                              Offer ends
                              <input type="datetime-local" value={offerEnds} onChange={(e) => setOfferEnds(e.target.value)} className="nx-input mt-1 min-h-10" />
                              <span className="mt-1 block font-normal text-slate-600">Customers see a countdown to this time. Sending stops once it passes.</span>
                            </label>
                          )}
                          {offerHasCoupon && (
                            <label className="block text-xs font-semibold text-slate-600">
                              Coupon code
                              <input value={offerCoupon} maxLength={15} onChange={(e) => setOfferCoupon(e.target.value)} placeholder="e.g. SAVE10" className="nx-input mt-1 min-h-10" />
                            </label>
                          )}
                          {(abEnabled || isRecurring) && <p className="text-xs font-semibold text-red-700">Offers can only be sent as a one-time broadcast without an A/B test.</p>}
                          {offerNeedsEnd && Number.isFinite(offerEndMs) && offerEndMs <= firstSendMs + 60_000 && <p className="text-xs font-semibold text-red-700">The offer must end after the broadcast is sent.</p>}
                        </div>
                      )}
                {isRecurring ? (
                  <p className="text-xs text-slate-600">Recurring broadcasts use one template. A/B experiments are available for one-time broadcasts.</p>
                ) : (
                <div className="rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
                  <label className="flex cursor-pointer items-start justify-between gap-4">
                    <span>
                      <span className="block text-sm font-semibold text-[var(--nx-text)]">
                        A/B test
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-[var(--nx-muted)]">
                        Send two template variants to separate groups and compare their delivery and read rates.
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label="A/B test"
                      checked={abEnabled}
                      onChange={(event) => {
                        setAbEnabled(event.target.checked);
                        setPreviewVariant("A");
                      }}
                      className="peer sr-only"
                    />
                    <span aria-hidden="true" className="mt-0.5 h-6 w-11 shrink-0 rounded-full bg-[var(--nx-border-strong)] p-0.5 transition-colors before:block before:size-5 before:rounded-full before:bg-[var(--nx-surface)] before:shadow-sm before:transition-transform peer-checked:bg-[#0b8560] peer-checked:before:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--ag-green-strong)] peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[var(--nx-surface-raised)]" />
                  </label>

                  {abEnabled ? (
                    <div className="mt-4 space-y-4 border-t border-[var(--nx-border)] pt-4">
                      <div>
                        <p id="broadcast-variant-template-label" className="mb-1.5 text-sm font-semibold text-[var(--nx-text)]">Variant B template</p>
                        <button type="button" aria-haspopup="dialog" aria-controls="broadcast-template-picker" aria-labelledby="broadcast-variant-template-label broadcast-variant-template-value" onClick={() => openTemplatePicker("B")}
                          className="nx-input flex min-h-10 w-full min-w-0 items-center justify-between gap-3 text-left hover:border-[var(--nx-border-strong)]">
                          <span id="broadcast-variant-template-value" className="min-w-0 truncate">{selectedTemplateB?.name ?? "Pick a different approved template"}</span>
                          <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-[var(--nx-muted)]" />
                        </button>
                      </div>
                      {selectedTemplateB && <TemplateLanguage key={selectedTemplateB.name} label="Variant B language" template={selectedTemplateB}
                        versions={templateVersions.filter(({ id }) => id !== templateId)} canAdd={false} onSelect={(id) => switchLanguage(id, "B")} onAdded={() => undefined} />}
                      {hasLocationB && <CampaignLocationFields value={locationB} onChange={setLocationB} variant="B" />}
                      {variantBKind === "gif" && (!nativeGifEnabled || !variantBHeaderUrl) && <p role="status" className="text-sm text-[var(--nx-muted)]">{nativeGifEnabled ? "Variant B needs a saved public HTTPS GIF header file." : "Variant B requires an eligible WhatsApp number connected to Meta Marketing Messages."}</p>}
                      <TemplateVariableFields variables={variablesB} values={valuesB} onChange={setValuesB} />
                      <label className="block text-xs font-semibold text-[var(--nx-muted)]">
                        Audience allocation
                        <input
                          type="range"
                          min={10}
                          max={90}
                          step={5}
                          value={allocationA}
                          onChange={(event) =>
                            setAllocationA(Number(event.target.value))
                          }
                          className="mt-3 w-full accent-[#0b8560]"
                        />
                        <span className="mt-2 flex justify-between text-xs font-medium text-[var(--nx-muted)]">
                          <span>Variant A · {allocationA}%</span>
                          <span>Variant B · {100 - allocationA}%</span>
                        </span>
                      </label>
                      {audienceSize < 2 ? (
                        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">
                          Add at least two recipients to run an experiment.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                )}
                    </>
                  ) : (
                    <section aria-labelledby="broadcast-template-empty" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 sm:p-5">
                      <div className="flex items-start gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]">
                          <LayoutTemplate size={19} aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <h3 id="broadcast-template-empty" className="font-semibold text-[var(--nx-text)]">No approved templates yet</h3>
                          <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">{missingTemplateConnection
                            ? "Connect your WhatsApp Business account to sync approved templates or submit your drafts to Meta."
                            : canCreateTemplate
                            ? "Choose a starter or create a template and submit it to Meta. If you already have approved templates in WhatsApp Manager, sync them here."
                            : "Browse the library for examples, or ask an account owner to submit a template to Meta."}</p>
                        </div>
                      </div>
                      {(templateCounts.draft > 0 || templateCounts.inReview > 0) && (
                        <div className="mt-3 flex flex-wrap gap-2 text-xs font-medium text-[var(--nx-text)]">
                          {templateCounts.draft > 0 && <span className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2.5 py-1.5">{templateCounts.draft} {templateCounts.draft === 1 ? "draft" : "drafts"}</span>}
                          {templateCounts.inReview > 0 && <span className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2.5 py-1.5">{templateCounts.inReview} in review</span>}
                          <Link href="/templates" target="_blank" rel="noreferrer" className="nx-workspace-button min-h-8">View saved templates</Link>
                        </div>
                      )}
                      {templateSyncError && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{templateSyncError}</p>}
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Link href="/templates?view=library" target="_blank" rel="noreferrer" className="nx-workspace-button nx-workspace-button-primary min-h-10">Open template library</Link>
                        {canCreateTemplate && <Link href="/templates/create" target="_blank" rel="noreferrer" className="nx-workspace-button min-h-10">Create a template</Link>}
                        {missingTemplateConnection && <Link href="/whatsapp-settings#primary-connection" target="_blank" rel="noreferrer" className="nx-workspace-button min-h-10">Connect WhatsApp</Link>}
                        {canCreateTemplate && !missingTemplateConnection && <button type="button" onClick={() => void syncApprovedTemplates()} disabled={syncingTemplates} className="nx-workspace-button min-h-10">
                          <RefreshCw size={15} aria-hidden="true" /> {syncingTemplates ? "Syncing…" : "Sync with Meta"}
                        </button>}
                        <button type="button" onClick={() => { setTemplateSyncError(null); void loadTemplates(); }} disabled={syncingTemplates} className="nx-workspace-button min-h-10">Refresh templates</button>
                      </div>
                    </section>
                  )}
              </>
            )}

            {step === 3 && (
              <>
                <dl className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs font-semibold text-slate-600">Campaign</dt><dd className="mt-1 break-words text-slate-900">{name.trim()}</dd></div>
                  <div><dt className="text-xs font-semibold text-slate-600">Audience</dt><dd className="mt-1 break-words text-slate-900">{audienceMode === "group" ? selectedGroup?.name : isDirectAudience ? `${audienceSize.toLocaleString()} unique numbers` : `${AUDIENCE_SOURCES.find(({ value }) => value === audienceMode)?.label} · ${audienceSize.toLocaleString()} eligible`}</dd></div>
                  <div><dt className="text-xs font-semibold text-slate-600">Template{abEnabled ? " A" : ""}</dt><dd className="mt-1 break-words text-slate-900">{selectedTemplate?.name}{selectedTemplate && ` · ${languageName(selectedTemplate.language)}`}</dd></div>
                  {headerKind && <div><dt className="text-xs font-semibold text-slate-600">Header {headerKind}</dt><dd className="mt-1 break-words text-slate-900">{headerMediaName || (mayOverrideHeader && enteredHeaderUrl ? "Public HTTPS link" : "Saved template header")}</dd></div>}
                  {headerLocationA && <div><dt className="text-xs font-semibold text-slate-600">Location{abEnabled ? " A" : ""}</dt><dd className="mt-1 break-words text-slate-900">{[headerLocationA.name, headerLocationA.address, `${headerLocationA.latitude}, ${headerLocationA.longitude}`].filter(Boolean).join(" · ")}</dd></div>}
                  <div>
                    <dt className="text-xs font-semibold text-slate-600">{isRecurring ? "First run" : "Timing"}</dt>
                    <dd className="mt-1 text-slate-900">
                      {sendMode === "schedule" ? scheduleDate?.toLocaleString() : "Queue immediately"}
                      {isRecurring && <span className="block text-xs text-slate-600">{timeZone}</span>}
                    </dd>
                  </div>
                  {isRecurring && <div><dt className="text-xs font-semibold text-slate-600">Repeat</dt><dd className="mt-1 text-slate-900">{interval > 1 ? `Every ${interval} ${cadenceUnit}s` : REPEAT_FREQUENCIES[frequency]} at the same local time · {repeatEnd === "forever" ? "until you stop it" : `${totalRuns} total runs${repeatEnd === "date" ? ` until ${repeatUntil}` : ""}`}</dd></div>}
                  {abEnabled && <div><dt className="text-xs font-semibold text-slate-600">Template B and split</dt><dd className="mt-1 break-words text-slate-900">{selectedTemplateB?.name}{selectedTemplateB && ` (${languageName(selectedTemplateB.language)})`} · {allocationA}% A / {100 - allocationA}% B</dd></div>}
                  {abEnabled && headerLocationB && <div><dt className="text-xs font-semibold text-slate-600">Location B</dt><dd className="mt-1 break-words text-slate-900">{[headerLocationB.name, headerLocationB.address, `${headerLocationB.latitude}, ${headerLocationB.longitude}`].filter(Boolean).join(" · ")}</dd></div>}
                  <div><dt className="text-xs font-semibold text-slate-600">Inbox</dt><dd className="mt-1 text-slate-900">{showInInbox ? "Show campaign messages" : "Hide campaign messages"}</dd></div>
                </dl>
                {!abEnabled && !isRecurring && (
                  <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                    <label className="block text-sm font-semibold text-[var(--nx-text)]">
                      Re-attempt failed messages
                      <select value={retryAfterHours} onChange={(event) => {
                        const choice = RETRY_HOURS.find((hours) => String(hours) === event.target.value);
                        if (choice !== undefined) { setRetryAfterHours(choice); setConfirmed(false); }
                      }} className="nx-input mt-1 min-h-11" aria-describedby="broadcast-retry-hint">
                        {RETRY_HOURS.map((hours) => <option key={hours} value={hours}>{hours === 0 ? "Don’t re-attempt" : `After ${hours} hours`}</option>)}
                      </select>
                    </label>
                    <p id="broadcast-retry-hint" className="mt-2 text-xs text-[var(--nx-muted)]">Failed sends get one more try after this time. If Meta holds a marketing message back because that person already got too many, it is sent again up to 3 times, a day or more apart. Delivered messages and people who opted out are never retried.</p>
                  </div>
                )}
                {isRecurring && (
                  <>
                    <details className="rounded-xl border border-slate-200 px-4 py-3 text-sm text-slate-700">
                      <summary className="cursor-pointer font-semibold">Upcoming runs ({timeZone})</summary>
                      <ol className="mt-2 list-decimal space-y-1 pl-5">
                        {scheduledRuns.map((run) => run && (
                          <li key={run.toISOString()}><time dateTime={run.toISOString()}>{formatScheduleTime(run)}</time></li>
                        ))}
                      </ol>
                    </details>
                    <p className="text-sm text-slate-600">{nextAudienceCheck} Stop future runs from Campaigns.</p>
                  </>
                )}
                <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 text-sm text-slate-700">
                  <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[#0b8560]" />
                  I reviewed the audience, message, and timing and confirm that these recipients agreed to receive WhatsApp messages.
                </label>
              </>
            )}
          </fieldset>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nx-border)] pt-4">
            {step > 0 ? <button type="button" disabled={busy || savedDraft} onClick={() => goToStep(step - 1)} className="nx-workspace-button min-h-10 rounded-xl px-3.5"><ArrowLeft size={16} aria-hidden="true" /> Back</button>
              : <Link href={CAMPAIGNS_PATH} className="nx-workspace-button min-h-10 rounded-xl px-3.5">Cancel</Link>}
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              {step >= 2 && <button type="button" disabled={!canSaveDraft || busy || savedDraft} onClick={() => void submit("draft")} className="nx-workspace-button min-h-10 rounded-xl px-3.5">{submissionMode === "draft" ? "Saving…" : "Save draft"}</button>}
              <button type="button" disabled={!canContinue || busy || savedDraft}
                aria-label={step < STEPS.length - 1 ? `Continue to ${STEPS[step + 1].toLowerCase()}` : undefined}
                onClick={() => step < STEPS.length - 1 ? goToStep(step + 1) : void submit("dispatch")}
                className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-3.5">
                {step < STEPS.length - 1 ? <>Next <ArrowRight size={16} aria-hidden="true" /></>
                  : submissionMode === "dispatch" ? "Submitting…"
                    : sendMode === "now" ? "Queue broadcast" : isRecurring ? "Schedule recurring broadcast" : "Schedule broadcast"}
              </button>
            </div>
          </div>
        </section>

        {step >= 2 && <aside aria-label="Message preview" className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <div className="rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
            <div className="mb-3 flex min-h-6 flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-muted)]">Preview</h3>
              {abEnabled ? (
                <span className="inline-flex rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-1">
                  {(["A", "B"] as const).map((variant) => (
                    <button
                      key={variant}
                      type="button"
                      onClick={() => setPreviewVariant(variant)}
                      aria-pressed={previewVariant === variant}
                      className={`rounded-md px-3 py-1 text-[10px] font-bold ${
                        previewVariant === variant
                          ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"
                          : "text-[var(--nx-muted)] hover:text-[var(--nx-text)]"
                      }`}
                    >
                      Variant {variant}
                    </button>
                  ))}
                </span>
              ) : null}
            </div>
            <div className="mx-auto min-h-[180px] rounded-xl bg-[#e5ddd5] p-3 dark:bg-[#172921]">
              {previewTemplate ? (
                <>
                  <div className="rounded-lg rounded-tl-none bg-white p-2.5 text-[13px] leading-snug text-slate-800 shadow-sm">
                    {previewTemplate.headerType === "TEXT" &&
                      previewTemplate.headerText && (
                        <div className="mb-1 font-semibold text-slate-900">
                          {previewTemplate.headerText}
                        </div>
                      )}
                    {previewKind && (
                      <div className="mb-1.5 overflow-hidden rounded-md bg-slate-100 text-center text-xs text-slate-600">
                        {previewKind === "image" && previewHeaderUrl ? (
                          <img src={previewHeaderUrl} alt="Template header preview" loading="lazy" referrerPolicy="no-referrer" className="max-h-36 w-full object-contain" />
                        ) : previewKind === "gif" && previewHeaderUrl ? (
                          <video src={previewHeaderUrl} aria-label="GIF header preview" muted loop controls playsInline preload="none" className="max-h-36 w-full object-contain" />
                        ) : previewHeaderUrl ? (
                          <a href={previewHeaderUrl} target="_blank" rel="noreferrer" className="block p-3 underline">Open header {previewKind}</a>
                        ) : <span className="block p-3 capitalize">{previewKind} header</span>}
                      </div>
                    )}
                    {previewTemplate.headerType?.toUpperCase() === "LOCATION" && (
                      <div className="mb-1.5 flex items-start gap-2 rounded-lg bg-[var(--nx-live-soft)] p-2.5 text-xs text-[var(--nx-text)]">
                        <MapPin size={16} className="mt-0.5 shrink-0 text-[var(--ag-green-strong)]" aria-hidden="true" />
                        <div className="min-w-0 break-words">
                          <p className="font-semibold">{previewLocation?.name || "Location pin"}</p>
                          {previewLocation?.address && <p className="mt-0.5">{previewLocation.address}</p>}
                          <p className="mt-0.5 text-[var(--nx-muted)]">{previewLocation ? `${previewLocation.latitude}, ${previewLocation.longitude}` : "Add coordinates to preview the location."}</p>
                        </div>
                      </div>
                    )}
                    <MessagePreviewBody body={previewTemplate.bodyText} values={previewVariant === "B" && abEnabled ? valuesB : valuesA} />
                    {previewTemplate.footerText && (
                      <div className="mt-1 text-[11px] text-slate-400">
                        {previewTemplate.footerText}
                      </div>
                    )}
                  </div>
                  {previewTemplate.buttons &&
                    previewTemplate.buttons.length > 0 && (
                      <div className="mt-1.5 space-y-1">
                        {previewTemplate.buttons.map((b, i) => (
                          <div
                            key={i}
                            className="rounded-xl bg-white py-1.5 text-center text-[12px] font-medium text-emerald-700 shadow-sm"
                          >
                            {BTN_ICON[b.type] ?? ""}
                            {b.text || "Button"}
                          </div>
                        ))}
                      </div>
                    )}
                </>
              ) : (
                <div className="grid min-h-[156px] content-center justify-items-center gap-2 text-center text-sm text-[#52483f] dark:text-[#bbcec4]">
                  <MessageSquare size={23} aria-hidden="true" />
                  <p>Pick a template to see it here.</p>
                </div>
              )}
            </div>
          </div>
        </aside>}
      </div>

      <dialog
        ref={templateDialog}
        id="broadcast-template-picker"
        aria-labelledby="broadcast-template-picker-title"
        onClose={() => {
          if (!templateDialog.current?.open) {
            setTemplatePicker(null);
            setTemplateSearch("");
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.currentTarget.close();
          }
        }}
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-2xl backdrop:bg-black/50"
      >
        <div className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
            <h2 id="broadcast-template-picker-title" className="min-w-0 text-lg font-semibold tracking-tight">{templatePicker === "B" ? "Choose a variant B template" : "Choose a message template"}</h2>
            <button type="button" aria-label="Close template picker" onClick={() => templateDialog.current?.close()} className="nx-workspace-button size-9 shrink-0 justify-center px-0">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <label className="relative mx-4 mb-3 block shrink-0 sm:mx-5">
            <span className="sr-only">Search templates</span>
            <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--nx-muted)]" />
            <input ref={templateSearchInput} type="search" value={templateSearch} onChange={(event) => setTemplateSearch(event.target.value)} placeholder="Search by name, language, or category"
              className="nx-input min-h-10 !pl-9" />
          </label>
          {approvedLanguages.length > 1 && (
            <label className="mx-4 mb-3 flex shrink-0 items-center gap-2 text-sm text-[var(--nx-muted)] sm:mx-5">
              Language
              <select value={templateLanguage} onChange={(event) => setTemplateLanguage(event.target.value)} className="nx-workspace-field nx-workspace-select min-h-10 flex-1 rounded-xl">
                <option value="">All languages</option>
                {approvedLanguages.map((code) => <option key={code} value={code}>{languageName(code)}</option>)}
              </select>
            </label>
          )}
          <div aria-label="Approved template results" className="min-h-0 max-h-[55dvh] overflow-y-auto overscroll-contain border-t border-[var(--nx-border)] px-4 py-3 sm:px-5">
            {templateMatches.length > 0 ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {templateMatches.map((template) => {
                  const selected = template.id === (templatePicker === "B" ? templateBId : templateId);
                  return <li key={template.id} className="min-w-0">
                    <button type="button" aria-pressed={selected} onClick={() => selectTemplate(template.id)}
                      className={`flex h-full min-h-28 w-full flex-col items-start gap-2 rounded-xl border p-3 text-left transition-colors focus-visible:outline-[var(--ag-green-strong)] ${selected ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)]" : "border-[var(--nx-border)] bg-[var(--nx-surface)] hover:border-[var(--nx-border-strong)] hover:bg-[var(--nx-surface-raised)]"}`}>
                      <span className="flex w-full items-start justify-between gap-2">
                        <span className="min-w-0 break-words text-sm font-semibold">{template.name}</span>
                        {selected && <Check size={16} className="shrink-0 text-[var(--ag-green-strong)]" aria-hidden="true" />}
                      </span>
                      <span className="line-clamp-2 break-words text-xs leading-relaxed text-[var(--nx-muted)]">{template.bodyText}</span>
                      <span className="mt-auto flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${TEMPLATE_CATEGORY_TONES[template.category] ?? "bg-[var(--nx-surface-raised)]"}`}>{template.category.toLowerCase()}</span>
                        {languageName(template.language)}
                      </span>
                    </button>
                  </li>;
                })}
              </ul>
            ) : <p role="status" className="px-2 py-7 text-center text-sm text-[var(--nx-muted)]">{templateQuery || templateLanguage ? "No approved templates match your search." : "No other approved templates are available."}</p>}
          </div>
        </div>
      </dialog>
    </DashboardShell>
  );
}
