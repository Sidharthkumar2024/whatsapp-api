"use client";

import { type FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, X } from "lucide-react";
import {
  getCommerceStarterCatalog,
  type CommerceStarter,
  type CommerceStarterProvider,
} from "@nexaflow/shared";
import { api, ApiClientError } from "../../../src/lib/api";

type StarterKind = CommerceStarter["kind"];
type ImportItem = { id: string; kind: StarterKind; resourceId: string; created: boolean };

const groups = [
  { kind: "template", label: "WhatsApp templates", selectionLabel: "Select all WhatsApp templates", href: "/dashboard/templates" },
  { kind: "chatbot", label: "Chatbots", selectionLabel: "Select all chatbots", href: "/chatbot" },
  { kind: "form", label: "WhatsApp forms", selectionLabel: "Select all WhatsApp forms", href: "/whatsapp-forms" },
] as const;
const checkboxClass = "size-4 shrink-0 accent-emerald-700 dark:accent-emerald-400";
const buttonClass = "nx-workspace-button min-h-10 px-4";

function draftHref(item: ImportItem) {
  const id = encodeURIComponent(item.resourceId);
  if (item.kind === "template") return `/dashboard/templates?draft=${id}`;
  if (item.kind === "chatbot") return `/flows/${id}/edit`;
  return null;
}

function GroupCheckbox({ label, ids, selected, toggle, disabled }: {
  label: string;
  ids: string[];
  selected: Set<string>;
  toggle: (ids: string[], checked: boolean) => void;
  disabled: boolean;
}) {
  const count = ids.filter((id) => selected.has(id)).length;
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-[var(--nx-text)]">
      <input
        type="checkbox"
        checked={count === ids.length}
        disabled={disabled}
        ref={(input) => { if (input) input.indeterminate = count > 0 && count < ids.length; }}
        onChange={(event) => toggle(ids, event.target.checked)}
        className={checkboxClass}
      />
      <span>{label}</span>
    </label>
  );
}

export function CommerceStarterPack({ provider, providerName, kinds }: {
  provider: CommerceStarterProvider;
  providerName: string;
  kinds: StarterKind[];
}) {
  const catalog = useMemo(() => getCommerceStarterCatalog(provider).filter(({ kind }) => kinds.includes(kind)), [provider, kinds]);
  const ids = catalog.map(({ id }) => id);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [result, setResult] = useState<ImportItem[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const created = result?.filter((item) => item.created).length ?? 0;
  const selectedIds = ids.filter((id) => selected.has(id));

  function toggle(items: string[], checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      for (const id of items) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function changeOpen(next: boolean) {
    if (pending) return;
    if (next) {
      setSelected(new Set(ids));
      setError(null);
      setResult(null);
    }
    setOpen(next);
  }

  async function importSelection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedIds.length || pending || result) return;
    setPending(true);
    setError(null);
    try {
      const response = await api.post<{ items: ImportItem[] }>(
        `/api/v1/integrations/${provider}/automation-starters/import`,
        { items: selectedIds },
      );
      setResult(response.items);
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Unable to import the starter pack. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (!catalog.length) return null;

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger asChild>
        <button type="button" aria-label={`Import ${providerName} starter pack`} className={`${buttonClass} nx-workspace-button-primary`}>
          <Download size={16} aria-hidden="true" />
          Import starter pack
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55" />
        <Dialog.Content
          data-portal-appearance-overlay
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100%_-_1.5rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-xl sm:w-[calc(100%_-_3rem)]"
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--nx-border)] px-4 py-4 sm:px-6">
            <div className="min-w-0">
              <Dialog.Title className="text-lg font-semibold">{providerName} starter pack</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-[var(--nx-muted)]">
                New items are saved as drafts for review. Previously imported items are reused.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" disabled={pending} className="nx-workspace-button size-11" aria-label="Close starter pack">
                <X size={18} aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <form aria-busy={pending} className="flex min-h-0 flex-1 flex-col" onSubmit={importSelection}>
            <div key={result ? "result" : "selection"} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              {result ? (
                <div className="space-y-4">
                  <p role="status" className="rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] p-3 text-sm font-medium">
                    {created} {created === 1 ? "draft created" : "drafts created"} · {result.length - created} already in your workspace
                  </p>
                  {groups.map((group) => {
                    const items = result.filter(({ kind }) => kind === group.kind);
                    if (!items.length) return null;
                    return (
                      <section key={group.kind} className="rounded-xl border border-[var(--nx-border)] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold">{group.label}</h3>
                          <Link href={group.href} className={buttonClass}>Open {group.label}</Link>
                        </div>
                        <ul className="mt-1 divide-y divide-[var(--nx-border)]">
                          {items.map((item) => {
                            const title = catalog.find(({ id }) => id === item.id)?.title ?? item.id;
                            const href = draftHref(item);
                            return (
                              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm">
                                {href ? <Link href={href} className="inline-flex min-h-11 items-center font-medium text-[var(--ag-green-strong)] underline underline-offset-2">{title}</Link> : <span className="py-2">{title}</span>}
                                <span className="text-xs text-[var(--nx-muted)]">{item.created ? "Draft created" : "Already imported"}</span>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3">
                  <GroupCheckbox label="Select all starters" ids={ids} selected={selected} toggle={toggle} disabled={pending} />
                  {groups.map((group) => {
                    const items = catalog.filter(({ kind }) => kind === group.kind);
                    if (!items.length) return null;
                    return (
                      <fieldset key={group.kind} className="min-w-0 rounded-xl border border-[var(--nx-border)] px-3 pb-2">
                        <legend className="px-1 text-sm font-semibold">{group.label}</legend>
                        <GroupCheckbox label={group.selectionLabel} ids={items.map(({ id }) => id)} selected={selected} toggle={toggle} disabled={pending} />
                        <div className="divide-y divide-[var(--nx-border)]">
                          {items.map((item) => (
                            <label key={item.id} className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5">
                              <input
                                type="checkbox"
                                checked={selected.has(item.id)}
                                disabled={pending}
                                onChange={(event) => toggle([item.id], event.target.checked)}
                                className={`${checkboxClass} mt-0.5`}
                                aria-label={item.title}
                                aria-describedby={`starter-${item.id}-description`}
                              />
                              <span className="min-w-0">
                                <span className="block text-sm font-medium">{item.title}</span>
                                <span id={`starter-${item.id}-description`} className="mt-0.5 block text-xs leading-5 text-[var(--nx-muted)]">
                                  {item.description}
                                </span>
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="border-t border-[var(--nx-border)] px-4 py-3 sm:px-6">
              {error && <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
              <div className="flex flex-wrap items-center justify-between gap-3">
                {result ? (
                  <Dialog.Close asChild><button type="button" className={`${buttonClass} nx-workspace-button-primary ml-auto`}>Done</button></Dialog.Close>
                ) : (
                  <>
                    <p className="text-sm text-[var(--nx-muted)]">{selectedIds.length} selected</p>
                    <div className="flex flex-wrap gap-2">
                      <Dialog.Close asChild><button type="button" disabled={pending} className={buttonClass}>Cancel</button></Dialog.Close>
                      <button type="submit" disabled={pending || selectedIds.length === 0} className={`${buttonClass} nx-workspace-button-primary`}>
                        {pending ? "Importing…" : "Import selected drafts"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
