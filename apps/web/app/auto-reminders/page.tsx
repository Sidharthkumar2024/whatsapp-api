"use client";

// Automation → Auto reminders. Rules start from a recipe, send an approved
// template on time, and stop when the customer acts (stop tag, reply, status,
// a later event such as an order). Payment reminders can offer "Already
// paid": the customer sends a reference and the team confirms (ADR-090).

import { phoneLabel } from "../../src/lib/contactIdentity";
import { Suspense, type KeyboardEvent, type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, BarChart3, Bell, Cake, CalendarCheck, CalendarClock, Clock3, FileText, FlaskConical, GraduationCap, Heart, List, MessageCircle, Pencil, Plus, Receipt, Repeat2, Settings2, ShoppingCart, Trash2, Wallet, X, type LucideIcon } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import styles from "./reminders.module.css";
import { plainWords } from "../../src/lib/utils";

type Kind = "appointment" | "date_field" | "monthly_tag" | "no_reply" | "tag_repeat" | "event";
interface AlreadyPaid { buttonText: string; claimTag: string; askText: string; thanksText: string }
const PAID_DEFAULTS: AlreadyPaid = {
  buttonText: "Already paid",
  claimTag: "payment_claimed",
  askText: "Thanks! Please reply with your payment reference (UTR or transaction ID) so we can match your payment.",
  thanksText: "Got it, thank you. We'll check and confirm shortly.",
};
const PAID_KINDS: Kind[] = ["date_field", "monthly_tag", "tag_repeat", "event"];
type ClaimStatus = "AWAITING_REFERENCE" | "CLAIMED" | "CONFIRMED" | "REJECTED";
interface Claim {
  id: string; status: ClaimStatus; reference: string | null; claimedAt: string; referenceAt: string | null; resolvedAt: string | null;
  paymentDueKey?: string | null;
  contact: { id: string; name: string; phoneNumber: string }; rule: { id: string; name: string } | null;
}
const CLAIM_LABEL: Record<ClaimStatus, string> = {
  AWAITING_REFERENCE: "Waiting for reference", CLAIMED: "Reference received", CONFIRMED: "Paid", REJECTED: "Not received",
};

function claimDueLabel(key: Claim["paymentDueKey"]): string | null {
  if (!key) return null;
  const period = key.split(":").at(-1);
  if (key.startsWith("date:") && period && /^\d{4}-\d{2}-\d{2}$/.test(period)) return `Due ${period}`;
  if (key.startsWith("month:") && period && /^\d{4}-\d{2}$/.test(period)) return `Billing month ${period}`;
  return "Linked payment";
}
interface Recipe { id: string; name: string; description: string; kind: Kind; config: Record<string, unknown>; bodyParams: string[] }
interface Rule {
  id: string; name: string; kind: Kind; recipe: string | null; enabled: boolean; config: Record<string, unknown>;
  templateName: string; languageCode: string; bodyParams: string[];
  last30Days: { sent: number; skipped: number; failed: number };
}
interface Settings {
  enabled: boolean; timezone: string; sendFrom: string; sendUntil: string; maxPerContactPerDay: number;
  skipIfLateMinutes: number; testMode: boolean; testNumber: string | null;
}
interface LogRow { id: string; dueAt: string; status: string; reason: string | null; testMode: boolean; createdAt: string; rule: { name: string } }
interface Template { id: string; name: string; language: string; status: string; category?: string; bodyText?: string }
const ABANDONED_CART_RECIPE = "abandoned_cart";

const tabs = [
  { id: "rules", label: "Reminders", icon: Bell },
  { id: "log", label: "Log", icon: List },
  { id: "reports", label: "Reports", icon: BarChart3 },
  { id: "claims", label: "Payment claims", icon: Receipt },
] as const;
type Tab = (typeof tabs)[number]["id"];

const recipeIcons: Record<string, LucideIcon> = {
  appointment: CalendarCheck, payment_due: Wallet, emi: Receipt, renewal: Repeat2,
  birthday: Cake, anniversary: Heart, monthly_fee: GraduationCap, no_reply: MessageCircle,
  after_visit: CalendarClock, abandoned_cart: ShoppingCart, documents: FileText,
};

const field = "mt-1 block min-h-9 w-full min-w-0 rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-2 py-1.5 text-sm text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]";
const control = "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3 text-sm font-medium text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)] active:bg-[var(--nx-control-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50";
const primary = "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-700 px-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 active:bg-emerald-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50";
const dialogSurface = "m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3.5 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55 sm:p-5";
const errorBox = "rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-[var(--nx-text)]";
const errText = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);
const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : "");
const nums = (v: string) => v.split(",").map((x) => Number(x.trim())).filter((n) => Number.isFinite(n) && String(n) !== "");

function RecipeCard({ icon: Icon, title, children, onClick, blank = false }: {
  icon: LucideIcon; title: string; children: ReactNode; onClick: () => void; blank?: boolean;
}) {
  const descriptionId = useId();
  return (
    <button type="button" aria-label={title} aria-describedby={descriptionId} onClick={onClick} className={`group flex h-full w-full items-start gap-2.5 rounded-xl border bg-[var(--nx-surface)] p-3 text-left transition-colors hover:border-[var(--nx-control-selected-border)] hover:bg-[var(--nx-control-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] ${blank ? "border-dashed border-[var(--nx-border-strong)]" : "border-[var(--nx-border)]"}`}>
      <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${blank ? "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]" : "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"}`}>
        <Icon aria-hidden="true" className="size-[17px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-[var(--nx-text)]">{title}</span>
        <span id={descriptionId} className="mt-0.5 block text-xs leading-relaxed text-[var(--nx-muted)]">{children}</span>
      </span>
      <ArrowUpRight aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-[var(--nx-muted)] group-hover:text-[var(--ag-green-strong)]" />
    </button>
  );
}

function SettingsSection({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--nx-border)] p-3">
      <h3 className="mb-2.5 flex items-center gap-2 text-sm font-semibold">
        <span className="grid size-7 place-items-center rounded-lg bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><Icon aria-hidden="true" className="size-4" /></span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function SettingsSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="relative flex min-h-9 cursor-pointer items-center justify-between gap-2 text-sm font-medium">
      {label}
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0" />
      <span aria-hidden="true" className="relative h-5 w-9 shrink-0 rounded-full bg-slate-500 transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-emerald-700 peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ag-green-strong)]" />
    </label>
  );
}

function ReminderReports({ rules }: { rules: Rule[] }) {
  const outcomes = [
    { id: "sent", label: "Sent", style: "text-[var(--ag-green-strong)]" },
    { id: "skipped", label: "Skipped", style: "text-amber-700 dark:text-amber-300" },
    { id: "failed", label: "Failed", style: "text-red-700 dark:text-red-300" },
  ] as const;
  const totals = rules.reduce((sum, { last30Days }) => ({
    sent: sum.sent + last30Days.sent,
    skipped: sum.skipped + last30Days.skipped,
    failed: sum.failed + last30Days.failed,
  }), { sent: 0, skipped: 0, failed: 0 });

  return (
    <div className="space-y-3">
      <header>
        <h2 className="text-base font-semibold text-[var(--nx-text)]">Reminder outcomes</h2>
        <p className="text-sm text-[var(--nx-muted)]">Live deliveries from your saved reminders in the last 30 days.</p>
      </header>
      <dl className="grid grid-cols-3 gap-2 sm:gap-3">
        {outcomes.map(({ id, label, style }) => (
          <div key={id} className="min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2.5 py-3 sm:px-4">
            <dt className="text-xs font-medium text-[var(--nx-muted)]">{label}</dt>
            <dd className={`mt-0.5 break-all text-lg font-semibold tabular-nums sm:text-2xl ${style}`}>{totals[id].toLocaleString()}</dd>
          </div>
        ))}
      </dl>
      {rules.length > 0 && (
        <div role="region" aria-label="Outcomes by reminder" tabIndex={0} className="overflow-x-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
          <table className="w-full min-w-[21rem] text-sm tabular-nums">
            <thead className="bg-[var(--nx-surface-raised)] text-left text-xs text-[var(--nx-muted)]">
              <tr><th scope="col" className="px-3 py-2">Reminder</th>{outcomes.map(({ id, label }) => <th key={id} scope="col" className="px-3 py-2 text-right">{label}</th>)}</tr>
            </thead>
            <tbody>{rules.map((rule) => (
              <tr key={rule.id} className="border-t border-[var(--nx-border)]">
                <th scope="row" className="px-3 py-2 text-left font-medium">{rule.name}</th>
                {outcomes.map(({ id }) => <td key={id} className="px-3 py-2 text-right">{rule.last30Days[id].toLocaleString()}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function describe(rule: Pick<Rule, "kind" | "config">): string {
  const c = rule.config;
  switch (rule.kind) {
    case "appointment": {
      const offsets = (c.offsetsMinutes as number[] | undefined) ?? [];
      return `${offsets.map((m) => (m < 0 ? `${Math.abs(m) >= 60 ? `${Math.abs(m) / 60} h` : `${Math.abs(m)} min`} before` : `${m >= 60 ? `${m / 60} h` : `${m} min`} after`)).join(", ")} the appointment`;
    }
    case "date_field": return `Contact date ${String(c.field)}: ${list(c.offsetsDays)} days (− before, + after) at ${String(c.time)}${c.repeat === "yearly" ? ", every year" : ""}`;
    case "monthly_tag": return `Every month on day ${String(c.dayOfMonth)} at ${String(c.time)} to tag ${String(c.tag)}`;
    case "no_reply": return `${list(c.hours)} hours after your message if no reply`;
    case "tag_repeat": return `While tagged ${String(c.tag)}: after ${String(c.firstAfterDays)} day(s), then every ${String(c.everyDays)} days, up to ${String(c.maxTimes)} times`;
    case "event": {
      const offsets = ((c.offsetsMinutes as number[] | undefined) ?? []).map((m) => (m % 1440 === 0 ? `${m / 1440} d` : m % 60 === 0 ? `${m / 60} h` : `${m} min`));
      const stops = (c.stopOnEvents as string[] | undefined) ?? [];
      return `${offsets.join(", ")} after ${String(c.event)}${stops.length ? `, unless ${stops.join(" or ")} comes first` : ""}`;
    }
  }
}

function useModal(open: boolean) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return ref;
}

function KindFields({ kind, config, set }: { kind: Kind; config: Record<string, unknown>; set: (c: Record<string, unknown>) => void }) {
  const str = (k: string) => (config[k] === undefined || config[k] === null ? "" : String(config[k]));
  const patch = (p: Record<string, unknown>) => set({ ...config, ...p });
  const stop = (
    <label className="text-xs font-medium text-slate-600">Stop if the contact is tagged (optional)
      <input value={str("stopIfTag")} onChange={(e) => patch({ stopIfTag: e.target.value || undefined })} placeholder="paid" className={field} />
    </label>
  );
  if (kind === "appointment") return (
    <div className="grid grid-cols-2 gap-2">
      <label className="col-span-2 text-xs font-medium text-slate-600">Minutes from the start (− before, + after), comma-separated
        <input value={list(config.offsetsMinutes)} onChange={(e) => patch({ offsetsMinutes: nums(e.target.value) })} placeholder="-1440, -120" className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">For appointments that are
        <select value={((config.statuses as string[]) ?? []).join(",")} onChange={(e) => patch({ statuses: e.target.value.split(",") })} className={`${field} nx-workspace-select min-h-10 pe-8`}>
          <option value="PENDING,CONFIRMED">Pending or confirmed</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="COMPLETED">Completed</option>
        </select>
      </label>
      {stop}
    </div>
  );
  if (kind === "date_field") return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">Contact field with the date
        <input value={str("field")} onChange={(e) => patch({ field: e.target.value.replace(/[^A-Za-z0-9_]/g, "") })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Days (− before, + after)
        <input value={list(config.offsetsDays)} onChange={(e) => patch({ offsetsDays: nums(e.target.value) })} placeholder="-3, 0, 3" className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">At
        <input type="time" value={str("time")} onChange={(e) => patch({ time: e.target.value })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Repeat
        <select value={str("repeat")} onChange={(e) => patch({ repeat: e.target.value })} className={`${field} nx-workspace-select min-h-10 pe-8`}>
          <option value="once">Once</option><option value="yearly">Every year</option>
        </select>
      </label>
      {stop}
    </div>
  );
  if (kind === "monthly_tag") return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">Contacts tagged
        <input value={str("tag")} onChange={(e) => patch({ tag: e.target.value })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Day of the month (1–28)
        <input type="number" min={1} max={28} value={str("dayOfMonth")} onChange={(e) => patch({ dayOfMonth: Number(e.target.value) })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">At
        <input type="time" value={str("time")} onChange={(e) => patch({ time: e.target.value })} className={field} />
      </label>
      {stop}
    </div>
  );
  if (kind === "event") return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">Event name
        <input value={str("event")} onChange={(e) => patch({ event: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") })} placeholder="cart_abandoned" className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Minutes after the event, comma-separated
        <input value={list(config.offsetsMinutes)} onChange={(e) => patch({ offsetsMinutes: nums(e.target.value) })} placeholder="60, 1440" className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Stop when one of these events comes later
        <input value={list(config.stopOnEvents)} onChange={(e) => patch({ stopOnEvents: e.target.value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean) })} placeholder="order_placed" className={field} />
      </label>
      {stop}
      <p className="col-span-2 text-xs text-slate-500">
        Shopify sends <code>cart_abandoned</code> for checkouts left without an order and <code>order_placed</code> for orders; WooCommerce sends <code>order_placed</code>.
        Other stores or your own software can send any event to <code>POST /api/public/v1/reminders/events</code>; its values (like <code>checkout_url</code>) can be used as {"{{checkout_url}}"}.
      </p>
    </div>
  );
  if (kind === "no_reply") return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">Hours after your message
        <input value={list(config.hours)} onChange={(e) => patch({ hours: nums(e.target.value) })} placeholder="24, 72" className={field} />
      </label>
      {stop}
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs font-medium text-slate-600">While contacts are tagged
        <input value={str("tag")} onChange={(e) => patch({ tag: e.target.value })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">At
        <input type="time" value={str("time")} onChange={(e) => patch({ time: e.target.value })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">First after (days)
        <input type="number" min={0} max={60} value={str("firstAfterDays")} onChange={(e) => patch({ firstAfterDays: Number(e.target.value) })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">Then every (days)
        <input type="number" min={1} max={60} value={str("everyDays")} onChange={(e) => patch({ everyDays: Number(e.target.value) })} className={field} />
      </label>
      <label className="text-xs font-medium text-slate-600">At most (times)
        <input type="number" min={1} max={20} value={str("maxTimes")} onChange={(e) => patch({ maxTimes: Number(e.target.value) })} className={field} />
      </label>
    </div>
  );
}

/** "Already paid" button settings for payment reminders (ADR-090). */
function AlreadyPaidFields({ config, set }: { config: Record<string, unknown>; set: (c: Record<string, unknown>) => void }) {
  const paid = config.alreadyPaid as AlreadyPaid | undefined;
  const patch = (p: Partial<AlreadyPaid>) => set({ ...config, alreadyPaid: { ...(paid ?? PAID_DEFAULTS), ...p } });
  return (
    <fieldset className="rounded-md border border-slate-200 p-3">
      <legend className="px-1 text-xs font-semibold text-slate-700">Already paid</legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!!paid} onChange={(e) => {
          const next = { ...config };
          if (e.target.checked) next.alreadyPaid = { ...PAID_DEFAULTS };
          else delete next.alreadyPaid;
          set(next);
        }} />
        Let customers tap a button to say they&apos;ve already paid
      </label>
      {paid && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="text-xs font-medium text-slate-600">Button text
            <input value={paid.buttonText} maxLength={25} onChange={(e) => patch({ buttonText: e.target.value })} className={field} />
            <span className="mt-1 block font-normal text-slate-500">Your template needs a quick-reply button with exactly this text.</span>
          </label>
          <label className="text-xs font-medium text-slate-600">Legacy pause tag
            <input value={paid.claimTag} maxLength={40} onChange={(e) => patch({ claimTag: e.target.value })} className={field} />
            <span className="mt-1 block font-normal text-slate-500">New claims pause the specific payment. Contacts with this existing tag still pause this rule.</span>
          </label>
          <label className="col-span-2 text-xs font-medium text-slate-600">Ask for the payment reference
            <textarea rows={2} maxLength={500} value={paid.askText} onChange={(e) => patch({ askText: e.target.value })} className={field} />
          </label>
          <label className="col-span-2 text-xs font-medium text-slate-600">After the customer sends it
            <textarea rows={2} maxLength={500} value={paid.thanksText} onChange={(e) => patch({ thanksText: e.target.value })} className={field} />
          </label>
        </div>
      )}
    </fieldset>
  );
}

export default function AutoRemindersPage() {
  return <Suspense fallback={<div className="p-10 text-sm text-slate-500">Loading…</div>}><AutoReminders /></Suspense>;
}

function AutoReminders() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const requestedRecipe = useSearchParams()?.get("recipe");
  const [tab, setTab] = useState<Tab>("rules");
  const [claims, setClaims] = useState<Claim[]>([]);
  const [claimFilter, setClaimFilter] = useState<"open" | "all">("open");
  const [rules, setRules] = useState<Rule[]>([]);
  const [rulesStatus, setRulesStatus] = useState<"loading" | "ready" | "error">("loading");
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"settings" | "new" | null>(null);
  const [draft, setDraft] = useState<{ recipe: string | null; name: string; kind: Kind; config: Record<string, unknown>; templateKey: string; bodyParams: string[] } | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<Settings | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const openedRecipeLink = useRef(false);
  const [editingRule, setEditingRule] = useState<string | null>(null);
  const [deleteRule, setDeleteRule] = useState<Rule | null>(null);
  const [deletingRule, setDeletingRule] = useState(false);
  const deleteRef = useModal(Boolean(deleteRule));
  const newRef = useModal(dialog === "new");
  const settingsRef = useModal(dialog === "settings");

  const approved = useMemo(() => templates.filter((t) => t.status === "APPROVED"), [templates]);
  const cartRecipe = draft?.recipe === ABANDONED_CART_RECIPE;
  const availableTemplates = cartRecipe ? approved.filter(({ category }) => category === "MARKETING") : approved;

  const startFrom = useCallback((recipe: Recipe | null) => {
    const first = recipe?.id === ABANDONED_CART_RECIPE ? undefined : approved[0];
    const templateKey = first ? `${first.name}|${first.language}` : "";
    setDraft(recipe
      ? { recipe: recipe.id, name: recipe.name, kind: recipe.kind, config: { ...recipe.config }, templateKey, bodyParams: [...recipe.bodyParams] }
      : { recipe: null, name: "New reminder", kind: "no_reply", config: { hours: [24] }, templateKey, bodyParams: ["{{first_name}}"] });
  }, [approved]);

  useEffect(() => {
    if (requestedRecipe !== "abandoned-cart") {
      openedRecipeLink.current = false;
      return;
    }
    if (!user || openedRecipeLink.current || dialog) return;
    const recipe = recipes.find(({ id }) => id === ABANDONED_CART_RECIPE);
    if (!recipe) return;
    openedRecipeLink.current = true;
    startFrom(recipe);
    setDialog("new");
  }, [dialog, recipes, requestedRecipe, startFrom, user]);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const [r, s] = await Promise.all([
        api.get<Rule[]>("/api/v1/auto-reminders/rules"),
        api.get<Settings>("/api/v1/auto-reminders/settings"),
      ]);
      setRules(r);
      setRulesStatus("ready");
      setSettings(s);
    } catch (e) {
      setRulesStatus("error");
      setErr(errText(e, "Unable to load auto reminders."));
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void load();
    void api.get<Recipe[]>("/api/v1/auto-reminders/recipes").then(setRecipes).catch(() => setRecipes([]));
    void api.get<Template[]>("/api/v1/templates").then(setTemplates).catch(() => setTemplates([]));
  }, [user, load]);

  useEffect(() => {
    if (!user || tab !== "log") return;
    let active = true;
    void api.get<LogRow[]>("/api/v1/auto-reminders/log?limit=100").then((rows) => {
      if (active) setLog(rows);
    }).catch((error: unknown) => {
      if (active) setErr(errText(error, "Unable to load the log."));
    });
    return () => { active = false; };
  }, [user, tab]);

  const loadClaims = useCallback(async (isCurrent: () => boolean = () => true) => {
    try {
      const rows = await api.get<Claim[]>("/api/v1/auto-reminders/claims");
      if (isCurrent()) setClaims(rows);
    } catch (e) {
      if (isCurrent()) setErr(errText(e, "Unable to load payment claims."));
    }
  }, []);
  useEffect(() => {
    if (!user || tab !== "claims") return;
    let active = true;
    void loadClaims(() => active);
    return () => { active = false; };
  }, [user, tab, loadClaims]);

  async function resolveClaim(claim: Claim, action: "confirm" | "reject") {
    const decision = `Mark ${claim.contact.name}'s payment as ${action === "confirm" ? "received" : "not received"}?`;
    const effect = claim.paymentDueKey
      ? action === "confirm" ? "Reminders for this payment will stop." : "Reminders for this payment can resume."
      : "This older claim has no linked payment due. Your decision is recorded and its old pause tag is released when no other claim needs it.";
    const question = `${decision} ${effect}`;
    if (!window.confirm(question)) return;
    try {
      setErr(null);
      await api.post(`/api/v1/auto-reminders/claims/${claim.id}/${action}`, {});
      setNotice(action === "confirm" ? "Marked as paid." : "Marked as not received.");
      void loadClaims();
    } catch (e) {
      setErr(errText(e, "Unable to update the claim."));
    }
  }
  const openClaims = claims.filter((c) => c.status === "AWAITING_REFERENCE" || c.status === "CLAIMED");
  const shownClaims = claimFilter === "open" ? openClaims : claims;

  function selectTab(next: Tab) {
    if (next === tab) return;
    setDialog(null);
    setDraft(null);
    setSettingsDraft(null);
    setErr(null);
    setNotice(null);
    setTab(next);
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, current: number) {
    const next = ({
      ArrowRight: (current + 1) % tabs.length,
      ArrowLeft: (current + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    } as Record<string, number>)[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabs[next].id);
    tabRefs.current[tabs[next].id]?.focus();
  }

  function openNewReminder() {
    setEditingRule(null);
    if (requestedRecipe === "abandoned-cart") openedRecipeLink.current = true;
    setErr(null);
    setDraft(null);
    setDialog("new");
  }

  function editReminder(rule: Rule) {
    setErr(null);
    setEditingRule(rule.id);
    setDraft({ recipe: rule.recipe, name: rule.name, kind: rule.kind, config: rule.config, templateKey: `${rule.templateName}|${rule.languageCode}`, bodyParams: rule.bodyParams });
    setDialog("new");
  }

  async function createRule() {
    if (!draft) return;
    const [templateName, languageCode] = draft.templateKey.split("|");
    if (!templateName) return setErr("Choose an approved template.");
    try {
      setErr(null);
      const payload = {
        name: draft.name, kind: draft.kind, recipe: draft.recipe, config: draft.config, templateName, languageCode,
        bodyParams: draft.bodyParams.filter((p) => p.trim()),
      };
      if (editingRule) await api.patch(`/api/v1/auto-reminders/rules/${editingRule}`, payload);
      else await api.post("/api/v1/auto-reminders/rules", payload);
      setDialog(null);
      setDraft(null);
      setNotice(editingRule ? "Reminder updated." : "Reminder created.");
      void load();
    } catch (e) {
      setErr(errText(e, "Unable to create the reminder."));
    }
  }

  async function toggle(rule: Rule) {
    try {
      await api.patch(`/api/v1/auto-reminders/rules/${rule.id}`, { enabled: !rule.enabled });
      void load();
    } catch (e) {
      setErr(errText(e, "Unable to update the reminder."));
    }
  }

  async function remove(rule: Rule) {
    setDeletingRule(true);
    try {
      await api.delete(`/api/v1/auto-reminders/rules/${rule.id}`);
      setDeleteRule(null);
      void load();
    } catch (e) {
      setErr(errText(e, "Unable to delete the reminder."));
    } finally {
      setDeletingRule(false);
    }
  }

  async function saveSettings(next: Settings | null = settingsDraft) {
    if (!next || settingsSaving) return;
    setSettingsSaving(true);
    try {
      setErr(null);
      const saved = await api.put<Settings>("/api/v1/auto-reminders/settings", next);
      setSettings(saved);
      setDialog(null);
      setNotice("Settings saved.");
    } catch (e) {
      setErr(errText(e, "Unable to save settings."));
    } finally {
      setSettingsSaving(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h1 className="text-xl font-semibold text-[var(--nx-text)] sm:text-2xl">Auto reminders</h1>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => { setErr(null); setSettingsDraft(settings); setDialog("settings"); }} disabled={!settings} className={control}>
              <Settings2 aria-hidden="true" className="size-4" /> Settings
            </button>
            <button type="button" onClick={openNewReminder} className={primary}>
              <Plus aria-hidden="true" className="size-4" /> New reminder
            </button>
          </div>
        </div>
        <p className="mt-1.5 max-w-2xl text-sm text-[var(--nx-muted)]">Schedule WhatsApp reminders with an approved template and stop them when the customer acts.</p>
      </header>

      {settings && (
        <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${settings.testMode ? "border-amber-500/40 bg-amber-500/10" : "border-[var(--nx-border)] bg-[var(--nx-surface)]"}`}>
          <fieldset disabled={settingsSaving}>
            <SettingsSwitch label={settings.enabled ? "Reminders are running" : "Reminders are paused"} checked={settings.enabled}
              onChange={(enabled) => void saveSettings({ ...settings, enabled })} />
          </fieldset>
          <p className="text-xs text-[var(--nx-muted)]">{settings.testMode
            ? `Test mode · sends to ${settings.testNumber}`
            : `Send window ${settings.sendFrom}–${settings.sendUntil} (${settings.timezone})${settings.maxPerContactPerDay ? ` · max ${settings.maxPerContactPerDay} per contact per day` : ""}`}
          </p>
        </div>
      )}
      {err && !dialog && <p role="alert" className={`mb-3 ${errorBox}`}>{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] px-3 py-2 text-sm text-[var(--nx-text)]">{notice}</p>}

      <div className="mb-3 inline-flex max-w-full flex-wrap gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1 text-sm" role="tablist" aria-label="Auto reminders views">
        {tabs.map(({ id, label, icon: Icon }, index) => (
          <button key={id} id={`reminder-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls={`reminder-panel-${id}`} tabIndex={tab === id ? 0 : -1}
            ref={(element) => { tabRefs.current[id] = element; }} onClick={() => selectTab(id)} onKeyDown={(event) => moveTab(event, index)}
            className={`inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 font-medium motion-safe:transition-colors active:bg-[var(--nx-control-selected)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] ${tab === id ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)]"}`}>
            <Icon aria-hidden="true" className="size-4" />{label}
            {id === "rules" && rulesStatus === "ready" && <span className="rounded-full bg-[var(--nx-surface)] px-1.5 text-xs tabular-nums">{rules.length}</span>}
          </button>
        ))}
      </div>

      <div key={tab} id={`reminder-panel-${tab}`} role="tabpanel" aria-labelledby={`reminder-tab-${tab}`} tabIndex={0} className={`${styles.panel} rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]`}>
      {tab === "rules" && (
        rulesStatus === "loading" ? <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">Loading reminders…</p>
        : rulesStatus === "error" ? <button type="button" className={control} onClick={() => { setRulesStatus("loading"); void load(); }}>Retry loading reminders</button>
        : rules.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3 py-5 text-center text-sm text-[var(--nx-muted)]">
            <p className="mb-3 font-medium text-[var(--nx-text)]">No reminders yet</p>
            <button type="button" className={primary} onClick={openNewReminder}><Plus size={16} aria-hidden="true" /> Start from a recipe</button>
          </div>
        ) : (
          <ul className="space-y-2">
            {rules.map((rule) => (
              <li key={rule.id} className="flex flex-col gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 break-words">
                  <p className="font-semibold text-[var(--nx-text)]">{rule.name} <span className={`ms-2 rounded-full px-1.5 py-0.5 text-[11px] ${rule.enabled ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>{rule.enabled ? "On" : "Off"}</span></p>
                  <p className="text-sm text-[var(--nx-muted)]">{describe(rule)}</p>
                  <p className="text-xs text-[var(--nx-muted)]">Template {rule.templateName} ({rule.languageCode}) · last 30 days: {rule.last30Days.sent} sent, {rule.last30Days.skipped} skipped, {rule.last30Days.failed} failed</p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button type="button" onClick={() => void toggle(rule)} className={control}>{rule.enabled ? "Turn off" : "Turn on"}</button>
                  <button type="button" onClick={() => editReminder(rule)} className={control}><Pencil size={14} aria-hidden="true" /> Edit</button>
                  <button type="button" onClick={() => { setErr(null); setDeleteRule(rule); }} className={`${control} nx-action-danger`}><Trash2 size={14} aria-hidden="true" /> Delete</button>
                </div>
              </li>
            ))}
          </ul>
        )
      )}

      {tab === "claims" && (
        <section aria-label="Payment claims">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="max-w-2xl text-sm text-slate-600">Customers who tapped “Already paid”. Reminders for the linked payment pause until you decide.</p>
            <select value={claimFilter} onChange={(e) => setClaimFilter(e.target.value === "all" ? "all" : "open")} className={`${control} nx-workspace-select pe-8`} aria-label="Show">
              <option value="open">To check ({openClaims.length})</option>
              <option value="all">All</option>
            </select>
          </div>
          <div role="region" aria-label="Scrollable payment claims" tabIndex={0} className="overflow-x-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-[var(--nx-surface-raised)] text-left text-xs text-[var(--nx-muted)]">
                <tr><th className="px-3 py-2">Customer</th><th className="px-3 py-2">Reminder</th><th className="px-3 py-2">Reference</th><th className="px-3 py-2">Status</th><th className="px-3 py-2"></th></tr>
              </thead>
              <tbody>
                {shownClaims.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-500">{claimFilter === "open" ? "Nothing to check." : "No claims yet."}</td></tr>}
                {shownClaims.map((c) => (
                  <tr key={c.id} className="border-t border-[var(--nx-border)] align-top">
                    <td className="px-3 py-2"><span className="font-medium">{c.contact.name}</span><span className="block text-xs text-slate-500">{phoneLabel(c.contact.phoneNumber)}</span></td>
                    <td className="px-3 py-2">{c.rule?.name ?? "—"}
                      <span className="block text-xs text-slate-500">{new Date(c.claimedAt).toLocaleString()}</span>
                      <span className="block text-xs text-slate-500">{claimDueLabel(c.paymentDueKey) ?? "Older claim without a linked payment due"}</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{c.reference ?? <span className="font-sans text-slate-500">Not sent yet</span>}</td>
                    <td className="px-3 py-2">{CLAIM_LABEL[c.status]}</td>
                    <td className="px-3 py-2 text-right">
                      {(c.status === "AWAITING_REFERENCE" || c.status === "CLAIMED") && (
                        <span className="inline-flex gap-2">
                          <button type="button" onClick={() => void resolveClaim(c, "confirm")} className={primary}>Paid</button>
                          <button type="button" onClick={() => void resolveClaim(c, "reject")} className={control}>Not received</button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "log" && (
        <div role="region" aria-label="Scrollable reminder log" tabIndex={0} className="overflow-x-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-[var(--nx-surface-raised)] text-left text-xs text-[var(--nx-muted)]"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Reminder</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Detail</th></tr></thead>
            <tbody>
              {log.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-500">Nothing sent yet.</td></tr>}
              {log.map((row) => (
                <tr key={row.id} className="border-t border-[var(--nx-border)]">
                  <td className="px-3 py-2">{new Date(row.createdAt).toLocaleString()}</td>
                  <td className="px-3 py-2">{row.rule.name}{row.testMode ? " (test)" : ""}</td>
                  <td className="px-3 py-2">{plainWords(row.status)}</td>
                  <td className="px-3 py-2 text-slate-600">{row.reason ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "reports" && <ReminderReports rules={rules} />}
      </div>

      <dialog ref={deleteRef} aria-label="Delete reminder" onCancel={event => { event.preventDefault(); if (!deletingRule) setDeleteRule(null); }}
        className={`${dialogSurface} max-w-md`}>
        <h2 className="text-lg font-semibold">Delete reminder?</h2>
        <p className="my-3 text-sm text-[var(--nx-muted)]">{deleteRule?.name} and its history will be deleted.</p>
        {deleteRule && err && <p role="alert" className={errorBox}>{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={deletingRule} onClick={() => setDeleteRule(null)} className={control}>Cancel</button>
          <button type="button" disabled={deletingRule} onClick={() => { if (deleteRule) void remove(deleteRule); }} className={`${control} nx-action-danger`}><Trash2 size={14} aria-hidden="true" /> Delete reminder</button>
        </div>
      </dialog>
      <dialog ref={newRef} onCancel={(event) => { event.preventDefault(); setDialog(null); }} aria-label={editingRule ? "Edit auto reminder" : "New auto reminder"}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-2xl overflow-y-auto border-l border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55 sm:p-6">
        <div className="mb-2 flex items-center justify-between gap-3 border-b border-[var(--nx-border)] pb-2">
          <h2 className="text-lg font-semibold">{editingRule ? "Edit auto reminder" : "New auto reminder"}</h2>
          <button type="button" onClick={() => setDialog(null)} aria-label="Close" className={control}><X aria-hidden="true" className="size-4" /></button>
        </div>
        {dialog === "new" && err && <p role="alert" className={`mb-2 ${errorBox}`}>{err}</p>}
        {!draft ? (
          <>
            <p className="mb-3 text-sm text-[var(--nx-muted)]">Choose a recipe, then adjust when it sends and which message to use.</p>
            <div className="grid auto-rows-fr gap-2 sm:grid-cols-2">
              {recipes.map((recipe) => (
                <RecipeCard key={recipe.id} icon={recipeIcons[recipe.id] ?? Bell} title={recipe.name} onClick={() => startFrom(recipe)}>
                  {recipe.description}
                </RecipeCard>
              ))}
              <RecipeCard icon={Plus} title="Start from scratch" onClick={() => startFrom(null)} blank>
                Set your own trigger and timing.
              </RecipeCard>
            </div>
          </>
        ) : (
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-slate-600">Name
              <input value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={field} />
            </label>
            {draft.recipe === null && (
              <label className="block text-xs font-medium text-slate-600">Type
                <select value={draft.kind} onChange={(e) => {
                  const kind = e.target.value as Kind;
                  // Start from the type's first recipe, without its "Already paid" button.
                  const { alreadyPaid: _paid, ...config } = recipes.find((r) => r.kind === kind)?.config ?? {};
                  setDraft({ ...draft, kind, config });
                }} className={`${field} nx-workspace-select min-h-10 pe-8`}>
                  <option value="appointment">Before or after an appointment</option>
                  <option value="date_field">Before or after a date on the contact</option>
                  <option value="monthly_tag">Every month, to a tag</option>
                  <option value="no_reply">When the customer has not replied</option>
                  <option value="tag_repeat">Repeat while a tag is on the contact</option>
                  <option value="event">After an event (abandoned cart, order…)</option>
                </select>
              </label>
            )}
            <KindFields kind={draft.kind} config={draft.config} set={(config) => setDraft({ ...draft, config })} />
            {PAID_KINDS.includes(draft.kind) && <AlreadyPaidFields config={draft.config} set={(config) => setDraft({ ...draft, config })} />}
            {cartRecipe && <p className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2 text-xs leading-relaxed text-[var(--nx-muted)]">Shopify checks that the checkout is still open and that the customer has opted in. A purchase for that checkout stops later reminders.</p>}
            <label className="block text-xs font-medium text-slate-600">{cartRecipe ? "Approved marketing template" : "Approved template"}
              <select value={draft.templateKey} onChange={(e) => setDraft({ ...draft, templateKey: e.target.value })} className={`${field} nx-workspace-select min-h-10 pe-8`}>
                {(cartRecipe || !availableTemplates.length) && <option value="">{availableTemplates.length ? "Choose a marketing template" : cartRecipe ? "No approved marketing templates yet" : "No approved templates yet"}</option>}
                {availableTemplates.map((t) => <option key={t.id} value={`${t.name}|${t.language}`}>{t.name} ({t.language})</option>)}
              </select>
            </label>
            <div>
              <p className="text-xs font-medium text-slate-600">Template variables, in order ({"{{name}}"}, {"{{first_name}}"}, {"{{date}}"}, {"{{time}}"}, {"{{service}}"}{draft.kind === "event" ? <>, and values sent with the event such as {"{{checkout_url}}"}</> : null})</p>
              {draft.bodyParams.map((p, i) => (
                <input key={i} aria-label={`Variable ${i + 1}`} value={p} onChange={(e) => setDraft({ ...draft, bodyParams: draft.bodyParams.map((x, xi) => (xi === i ? e.target.value : x)) })} className={field} />
              ))}
              <div className="mt-1 flex gap-3">
                {draft.bodyParams.length < 10 && <button type="button" className={`${control} nx-action-positive`} onClick={() => setDraft({ ...draft, bodyParams: [...draft.bodyParams, ""] })}>Add variable</button>}
                {draft.bodyParams.length > 0 && <button type="button" className={`${control} nx-action-danger`} onClick={() => setDraft({ ...draft, bodyParams: draft.bodyParams.slice(0, -1) })}>Remove last</button>}
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-1.5 border-t border-[var(--nx-border)] pt-2">
              <button type="button" onClick={() => { setErr(null); if (editingRule) setDialog(null); else setDraft(null); }} className={control}>{editingRule ? "Cancel" : "Back"}</button>
              <button type="button" onClick={() => void createRule()} disabled={cartRecipe && !draft.templateKey} className={primary}>{editingRule ? "Save reminder" : "Create reminder"}</button>
            </div>
          </div>
        )}
      </dialog>

      <dialog ref={settingsRef} onCancel={(event) => { event.preventDefault(); if (!settingsSaving) setDialog(null); }} aria-label="Reminder settings"
        className={`${dialogSurface} max-w-2xl`}>
        <div className="mb-3 flex items-start justify-between gap-3 border-b border-[var(--nx-border)] pb-2.5">
          <div>
            <h2 className="text-lg font-semibold">Reminder settings</h2>
            <p className="text-sm text-[var(--nx-muted)]">These apply to every auto reminder.</p>
          </div>
          <button type="button" disabled={settingsSaving} onClick={() => setDialog(null)} aria-label="Close" className={control}><X aria-hidden="true" className="size-4" /></button>
        </div>
        {dialog === "settings" && err && <p role="alert" className={`mb-2 ${errorBox}`}>{err}</p>}
        {settingsDraft && (
          <form onSubmit={(event) => { event.preventDefault(); void saveSettings(); }}>
            <fieldset disabled={settingsSaving} className="space-y-2.5">
              <SettingsSection icon={Clock3} title="Sending window">
                <SettingsSwitch label="Reminders are running" checked={settingsDraft.enabled} onChange={(enabled) => setSettingsDraft({ ...settingsDraft, enabled })} />
                <div className="mt-2 grid grid-cols-2 items-end gap-2 text-xs font-medium text-[var(--nx-muted)]">
                  <label className="min-w-0">Send from<input type="time" required value={settingsDraft.sendFrom} onChange={(e) => setSettingsDraft({ ...settingsDraft, sendFrom: e.target.value })} className={field} /></label>
                  <label className="min-w-0">Send until<input type="time" required value={settingsDraft.sendUntil} onChange={(e) => setSettingsDraft({ ...settingsDraft, sendUntil: e.target.value })} className={field} /></label>
                  <label className="col-span-2">Time zone<input required value={settingsDraft.timezone} onChange={(e) => setSettingsDraft({ ...settingsDraft, timezone: e.target.value })} className={field} /></label>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[var(--nx-muted)]">Outside the sending window, reminders wait for the next opening or skip if they are too late.</p>
              </SettingsSection>
              <SettingsSection icon={Bell} title="Delivery limits">
                <div className="grid grid-cols-2 items-end gap-2 text-xs font-medium text-[var(--nx-muted)]">
                  <label>Max per contact per day<input type="number" min={0} max={20} value={settingsDraft.maxPerContactPerDay} onChange={(e) => setSettingsDraft({ ...settingsDraft, maxPerContactPerDay: Number(e.target.value) })} className={field} /></label>
                  <label>Skip after this many minutes<input type="number" min={0} max={10080} value={settingsDraft.skipIfLateMinutes} onChange={(e) => setSettingsDraft({ ...settingsDraft, skipIfLateMinutes: Number(e.target.value) })} className={field} /></label>
                </div>
                <p className="mt-2 text-xs text-[var(--nx-muted)]">Use 0 to turn either limit off.</p>
              </SettingsSection>
              <SettingsSection icon={FlaskConical} title="Test delivery">
                <SettingsSwitch label="Test mode" checked={settingsDraft.testMode} onChange={(testMode) => setSettingsDraft({ ...settingsDraft, testMode })} />
                <p className="text-xs text-[var(--nx-muted)]">Sends reminders to your test number in place of the customer.</p>
                {settingsDraft.testMode && (
                  <label className="mt-2 block text-xs font-medium text-[var(--nx-muted)]">Your WhatsApp number (with country code)
                    <input type="tel" required value={settingsDraft.testNumber ?? ""} onChange={(e) => setSettingsDraft({ ...settingsDraft, testNumber: e.target.value })} placeholder="+919876543210" className={field} />
                  </label>
                )}
              </SettingsSection>
              <div className="flex flex-wrap justify-end gap-1.5 border-t border-[var(--nx-border)] pt-2.5">
                <button type="button" onClick={() => setDialog(null)} className={control}>Cancel</button>
                <button type="submit" className={primary}>{settingsSaving ? "Saving…" : "Save settings"}</button>
              </div>
            </fieldset>
          </form>
        )}
      </dialog>
    </DashboardShell>
  );
}
