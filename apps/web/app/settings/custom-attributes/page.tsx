"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  Database,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface Attr {
  id: string;
  appliesTo: "CONVERSATION" | "CONTACT";
  key: string;
  label: string;
  type: "TEXT" | "NUMBER" | "LINK" | "DATE" | "LIST" | "CHECKBOX";
  description: string | null;
  options: string[];
  defaultValue: string | number | boolean | null;
}

const TYPES = ["TEXT", "NUMBER", "LINK", "DATE", "LIST", "CHECKBOX"] as const;
type AttrType = (typeof TYPES)[number];
interface FieldForm {
  appliesTo: Attr["appliesTo"];
  label: string;
  type: AttrType;
  description: string;
  options: string;
  defaultValue: string;
}
const EMPTY: FieldForm = {
  appliesTo: "CONVERSATION",
  label: "",
  type: "TEXT",
  description: "",
  options: "",
  defaultValue: "",
};

function titleCase(value: string) {
  return value.charAt(0) + value.slice(1).toLowerCase();
}

function defaultValueLabel(value: Attr["defaultValue"]) {
  if (value === null) return "Not configured";
  if (typeof value === "boolean") return value ? "Checked" : "Unchecked";
  return String(value);
}

function StatCard({
  value,
  label,
  icon: Icon,
}: {
  value: number;
  label: string;
  icon: typeof Database;
}) {
  return (
    <div className="rounded-[16px] border border-[#e4e4eb] bg-white p-4 shadow-[0_8px_24px_rgba(31,29,73,.04)]">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-2xl font-semibold tracking-tight text-[#1f1d49]">
            {value}
          </div>
          <div className="mt-1 text-xs font-medium text-[#777783]">{label}</div>
        </div>
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f2f0ff] text-[#6d5dfc]">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}

export default function CustomAttributesPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<Attr[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | Attr["type"]>("ALL");
  const [scopeFilter, setScopeFilter] = useState<"ALL" | Attr["appliesTo"]>(
    "ALL",
  );

  const visibleItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter !== "ALL" && item.type !== typeFilter) return false;
      if (scopeFilter !== "ALL" && item.appliesTo !== scopeFilter) return false;
      if (!needle) return true;
      return [
        item.label,
        item.key,
        item.description ?? "",
        defaultValueLabel(item.defaultValue),
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [items, query, scopeFilter, typeFilter]);

  const defaultCount = useMemo(
    () => items.filter((item) => item.defaultValue !== null).length,
    [items],
  );

  async function refresh(showProgress = false) {
    if (showProgress) setSyncing(true);
    try {
      setErr(null);
      setItems(await api.get<Attr[]>("/api/v1/custom-attributes"));
    } catch (error) {
      setErr(
        error instanceof ApiClientError
          ? error.message
          : "Unable to load form fields.",
      );
    } finally {
      if (showProgress) setSyncing(false);
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function reset() {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY);
  }

  function startEdit(item: Attr) {
    setEditingId(item.id);
    setForm({
      appliesTo: item.appliesTo,
      label: item.label,
      type: item.type,
      description: item.description ?? "",
      options: item.options.join(", "),
      defaultValue: item.defaultValue === null ? "" : String(item.defaultValue),
    });
    setShowForm(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const options =
        form.type === "LIST"
          ? form.options
              .split(",")
              .map((option) => option.trim())
              .filter(Boolean)
          : undefined;
      const payload = {
        label: form.label,
        type: form.type,
        description: form.description || undefined,
        options,
        defaultValue:
          form.defaultValue === ""
            ? null
            : form.type === "NUMBER"
              ? Number(form.defaultValue)
              : form.type === "CHECKBOX"
                ? form.defaultValue === "true"
                : form.defaultValue,
      };
      if (editingId) {
        await api.patch(`/api/v1/custom-attributes/${editingId}`, payload);
      } else {
        await api.post("/api/v1/custom-attributes", {
          appliesTo: form.appliesTo,
          ...payload,
        });
      }
      reset();
      await refresh();
    } catch (error) {
      setErr(
        error instanceof ApiClientError
          ? error.message
          : "Unable to save the form field.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (
      !confirm(
        "Delete this form field? Existing values on records are unaffected.",
      )
    )
      return;
    try {
      await api.delete(`/api/v1/custom-attributes/${id}`);
      await refresh();
    } catch (error) {
      setErr(
        error instanceof ApiClientError
          ? error.message
          : "Unable to delete the form field.",
      );
    }
  }

  if (loading || !user)
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  const conversationCount = items.filter(
    (item) => item.appliesTo === "CONVERSATION",
  ).length;
  const contactCount = items.length - conversationCount;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8d8b9d]">
            WhatsApp · Bot · Form Fields
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#1f1d49]">
            Form Fields
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[#777783]">
            Create reusable fields for chatbot conversations, contact capture
            and WhatsApp forms.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void refresh(true)}
            disabled={syncing}
            className="nx-button nx-button-secondary"
          >
            <RefreshCw
              className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {syncing ? "Syncing…" : "Sync fields"}
          </button>
          <button
            type="button"
            onClick={() => (showForm ? reset() : setShowForm(true))}
            className="nx-button nx-button-primary"
          >
            {showForm ? null : <Plus className="h-4 w-4" aria-hidden="true" />}
            {showForm ? "Cancel" : "Add field"}
          </button>
        </div>
      </header>

      {err ? (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {err}
        </div>
      ) : null}

      {showForm ? (
        <form
          onSubmit={submit}
          className="mb-5 grid gap-4 rounded-[18px] border border-[#dedbea] bg-white p-5 shadow-[0_14px_42px_rgba(31,29,73,.06)] md:grid-cols-2"
        >
          <div className="md:col-span-2">
            <h2 className="font-semibold text-[#1f1d49]">
              {editingId ? "Edit form field" : "New form field"}
            </h2>
            <p className="mt-1 text-xs text-[#777783]">
              Field IDs are generated safely and remain tenant-scoped.
            </p>
          </div>
          <label className="text-xs font-semibold text-[#656273]">
            Applies to
            <select
              value={form.appliesTo}
              disabled={Boolean(editingId)}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  appliesTo: event.target.value as Attr["appliesTo"],
                }))
              }
              className="nx-input mt-1 disabled:bg-[#f6f5f9]"
            >
              <option value="CONVERSATION">Conversation</option>
              <option value="CONTACT">Contact</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-[#656273]">
            Field type
            <select
              value={form.type}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  type: event.target.value as AttrType,
                  defaultValue: "",
                }))
              }
              className="nx-input mt-1"
            >
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {titleCase(type)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-[#656273] md:col-span-2">
            Display name
            <input
              required
              maxLength={60}
              value={form.label}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  label: event.target.value,
                }))
              }
              placeholder="e.g. Order ID, Plan tier"
              className="nx-input mt-1"
            />
          </label>
          {form.type === "LIST" ? (
            <label className="text-xs font-semibold text-[#656273] md:col-span-2">
              Options
              <input
                value={form.options}
                onChange={(event) =>
                  setForm((current) => {
                    const options = event.target.value;
                    const defaultStillExists = options
                      .split(",")
                      .some(
                        (option) =>
                          option.trim().toLowerCase() ===
                          current.defaultValue.toLowerCase(),
                      );
                    return {
                      ...current,
                      options,
                      defaultValue: defaultStillExists
                        ? current.defaultValue
                        : "",
                    };
                  })
                }
                placeholder="Low, Medium, High"
                className="nx-input mt-1"
              />
              <span className="mt-1 block font-normal text-[#9693a2]">
                Separate options with commas.
              </span>
            </label>
          ) : null}
          <label className="text-xs font-semibold text-[#656273] md:col-span-2">
            Default value{" "}
            <span className="font-normal text-[#9693a2]">(optional)</span>
            {form.type === "CHECKBOX" ? (
              <select
                value={form.defaultValue}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    defaultValue: event.target.value,
                  }))
                }
                className="nx-input mt-1"
              >
                <option value="">No default</option>
                <option value="true">Checked</option>
                <option value="false">Unchecked</option>
              </select>
            ) : form.type === "LIST" ? (
              <select
                value={form.defaultValue}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    defaultValue: event.target.value,
                  }))
                }
                className="nx-input mt-1"
              >
                <option value="">No default</option>
                {form.options
                  .split(",")
                  .map((option) => option.trim())
                  .filter(Boolean)
                  .map((option) => (
                    <option key={option.toLowerCase()} value={option}>
                      {option}
                    </option>
                  ))}
              </select>
            ) : (
              <input
                type={
                  form.type === "NUMBER"
                    ? "number"
                    : form.type === "DATE"
                      ? "date"
                      : form.type === "LINK"
                        ? "url"
                        : "text"
                }
                step={form.type === "NUMBER" ? "any" : undefined}
                maxLength={form.type === "NUMBER" ? undefined : 500}
                value={form.defaultValue}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    defaultValue: event.target.value,
                  }))
                }
                placeholder={
                  form.type === "LINK"
                    ? "https://example.com"
                    : form.type === "TEXT"
                      ? "Applied to every new record"
                      : undefined
                }
                className="nx-input mt-1"
              />
            )}
            <span className="mt-1 block font-normal text-[#9693a2]">
              Applied only to new {form.appliesTo.toLowerCase()} records when no
              explicit value is supplied.
            </span>
          </label>
          <label className="text-xs font-semibold text-[#656273] md:col-span-2">
            Helper text
            <input
              maxLength={200}
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  description: event.target.value,
                }))
              }
              placeholder="Explain where this information is used"
              className="nx-input mt-1"
            />
          </label>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="nx-button nx-button-primary disabled:opacity-60"
            >
              {busy ? "Saving…" : editingId ? "Save changes" : "Create field"}
            </button>
          </div>
        </form>
      ) : null}

      <section
        aria-label="Form field summary"
        className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard value={items.length} label="Total fields" icon={Database} />
        <StatCard
          value={conversationCount}
          label="Conversation fields"
          icon={MessageSquare}
        />
        <StatCard value={contactCount} label="Contact fields" icon={Users} />
        <StatCard
          value={defaultCount}
          label="Defaults configured"
          icon={Database}
        />
      </section>

      <section className="mb-5 rounded-[16px] border border-[#e4e4eb] bg-white p-3">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_11rem_11rem_auto] lg:items-end">
          <label className="relative block">
            <span className="sr-only">Search fields</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9696a3]"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search fields by label or ID…"
              className="nx-input h-10 pl-9"
            />
          </label>
          <label className="text-[10px] font-semibold uppercase tracking-wide text-[#777783]">
            Field type
            <select
              value={typeFilter}
              onChange={(event) =>
                setTypeFilter(event.target.value as typeof typeFilter)
              }
              className="nx-input mt-1 h-10 text-xs normal-case tracking-normal"
            >
              <option value="ALL">All types</option>
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {titleCase(type)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[10px] font-semibold uppercase tracking-wide text-[#777783]">
            Applies to
            <select
              value={scopeFilter}
              onChange={(event) =>
                setScopeFilter(event.target.value as typeof scopeFilter)
              }
              className="nx-input mt-1 h-10 text-xs normal-case tracking-normal"
            >
              <option value="ALL">All records</option>
              <option value="CONVERSATION">Conversation</option>
              <option value="CONTACT">Contact</option>
            </select>
          </label>
          <div className="pb-2 text-xs font-semibold text-[#777783] lg:text-right">
            {visibleItems.length} of {items.length} fields
          </div>
        </div>
      </section>

      <section
        aria-label="Form fields"
        className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3"
      >
        {visibleItems.map((item) => (
          <article
            key={item.id}
            className="rounded-[16px] border border-[#e4e4eb] bg-white p-5 shadow-[0_8px_24px_rgba(31,29,73,.04)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate font-semibold text-[#1f1d49]">
                  {item.label}
                </h2>
                <p className="mt-1 truncate font-mono text-[11px] text-[#8d8b9d]">
                  Field ID: {item.key}
                </p>
              </div>
              <span className="rounded-full border border-[#d8d5ff] bg-[#f6f5ff] px-2 py-1 text-[10px] font-semibold text-[#6d5dfc]">
                {titleCase(item.type)}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-[10px] font-semibold">
              <span className="rounded-full bg-[#edf9f3] px-2 py-1 text-[#16825d]">
                {titleCase(item.appliesTo)}
              </span>
              {item.type === "LIST" ? (
                <span className="rounded-full bg-[#fff7e8] px-2 py-1 text-[#9b6711]">
                  {item.options.length} options
                </span>
              ) : null}
              {item.defaultValue !== null ? (
                <span className="max-w-full truncate rounded-full bg-[#eef4ff] px-2 py-1 text-[#335ea8]">
                  Default: {defaultValueLabel(item.defaultValue)}
                </span>
              ) : null}
            </div>
            <p className="mt-4 min-h-10 text-xs leading-5 text-[#777783]">
              {item.description ||
                "No helper text has been added for this field."}
            </p>
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-[#efedf4] pt-4">
              <button
                type="button"
                onClick={() => startEdit(item)}
                className="nx-button nx-button-secondary px-3 py-2"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
              </button>
              <button
                type="button"
                onClick={() => void remove(item.id)}
                className="nx-button nx-button-danger px-3 py-2"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
              </button>
            </div>
          </article>
        ))}
        {visibleItems.length === 0 ? (
          <div className="md:col-span-2 2xl:col-span-3 rounded-[18px] border border-dashed border-[#d8d5df] bg-white px-6 py-14 text-center">
            <Database
              className="mx-auto h-8 w-8 text-[#aaa7b5]"
              aria-hidden="true"
            />
            <h2 className="mt-3 font-semibold text-[#1f1d49]">
              No matching fields
            </h2>
            <p className="mt-1 text-sm text-[#777783]">
              Change the filters or add your first reusable form field.
            </p>
          </div>
        ) : null}
      </section>
    </DashboardShell>
  );
}
