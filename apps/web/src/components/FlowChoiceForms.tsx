"use client";

// Settings for the WhatsApp steps a customer can tap: reply buttons, list
// menus and link buttons. Every limit comes from WA_LIMITS (Meta's rules).

import { useId, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ExternalLink, List, Plus, X } from "lucide-react";
import { WA_LIMITS } from "@nexaflow/shared";

type Config = Record<string, unknown>;
type Patch = (config: Config) => void;
export interface Choice { id?: string; title?: string; description?: string }

const field = "mt-1 w-full rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-2 py-1.5 text-xs text-[var(--nx-text)] outline-none placeholder:text-[var(--nx-muted)] focus:border-[var(--ag-green-strong)] focus:ring-1 focus:ring-[var(--ag-green-strong)]";
const small = "grid size-8 shrink-0 place-items-center rounded-lg text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-35";
const text = (value: unknown) => (typeof value === "string" ? value : "");
const hasVariable = (value: string) => value.includes("{{");

/** The choices saved on a reply-button or list step. */
export function readChoices(value: unknown): Choice[] {
  return Array.isArray(value) ? value.filter((item): item is Choice => Boolean(item) && typeof item === "object") : [];
}

export function nextChoiceId(prefix: string, ids: Iterable<string | undefined>): string {
  const used = new Set(ids);
  let number = 1;
  while (used.has(`${prefix}_${number}`)) number += 1;
  return `${prefix}_${number}`;
}

/** Give every choice a unique, safe id so each one can own a path. */
export function withUniqueIds(choices: Choice[], prefix: string): Choice[] {
  const used = new Set<string>();
  return choices.map((choice) => {
    const id = typeof choice.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(choice.id) && !used.has(choice.id)
      ? choice.id : nextChoiceId(prefix, [...used, ...choices.map((item) => item.id)]);
    used.add(id);
    return { ...choice, id };
  });
}

function LimitedText({ label, value, max, onChange, rows, placeholder, ariaLabel }: {
  label?: string; value: string; max: number; onChange: (value: string) => void; rows?: number; placeholder?: string; ariaLabel?: string;
}) {
  const hint = useId();
  const over = !hasVariable(value) && value.trim().length > max;
  const props = { value, placeholder, "aria-label": ariaLabel ?? label, "aria-describedby": hint, "aria-invalid": over || undefined, className: field };
  return <label className="block min-w-0 text-xs font-medium text-[var(--nx-text)]">
    <span className="flex items-center justify-between gap-2">
      <span aria-hidden="true">{label}</span>
      <span id={hint} className={`text-[11px] font-normal tabular-nums ${over ? "font-semibold text-[var(--nx-danger-text)]" : "text-[var(--nx-muted)]"}`}>
        {value.length}/{max}<span className="sr-only"> characters</span>
      </span>
    </span>
    {rows
      ? <textarea {...props} rows={rows} onChange={(event) => onChange(event.target.value)} />
      : <input {...props} maxLength={hasVariable(value) ? undefined : max} onChange={(event) => onChange(event.target.value)} />}
  </label>;
}

function HeaderFooter({ config, patch, limits }: { config: Config; patch: Patch; limits: { headerText: number; footerText: number } }) {
  const header = text(config.header);
  const footer = text(config.footer);
  return <details className="rounded-lg border border-[var(--nx-border)] px-2.5 py-2" open={Boolean(header || footer) || undefined}>
    <summary className="cursor-pointer text-xs font-medium text-[var(--nx-text)]">Header and footer (optional)</summary>
    <div className="mt-2 space-y-2">
      <LimitedText label="Header" value={header} max={limits.headerText} onChange={(value) => patch({ header: value || undefined })} />
      <LimitedText label="Footer" value={footer} max={limits.footerText} onChange={(value) => patch({ footer: value || undefined })} />
    </div>
  </details>;
}

/** What the customer sees on WhatsApp, with sample contact details. */
export function CustomerBubble({ text: message, header, footer, children, dynamicText = "" }: {
  text: string; header?: string; footer?: string; children?: ReactNode; dynamicText?: string;
}) {
  const samples = new Map([["first_name", "Asha"], ["name", "Asha Patel"], ["phone", "+919000000000"]]);
  const token = /\{\{\s*([\w.]+)\s*\}\}/g;
  const render = (value: string) => value.replace(token, (match, key: string) => samples.get(key) ?? match);
  const dynamic = [message, header ?? "", footer ?? "", dynamicText].some((value) => [...value.matchAll(token)].some(([, key]) => !samples.has(key)));
  const body = render(message);
  return <section aria-label="Customer preview" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-slate-900">
    <strong>Customer preview · sample</strong>
    <div className="mt-2 max-h-72 overflow-auto rounded-lg rounded-tl-none bg-white p-3 shadow-sm">
      {header?.trim() && <p className="mb-1 break-words font-semibold">{render(header)}</p>}
      <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{body.trim() ? body : "Write a message to preview it."}</p>
      {footer?.trim() && <p className="mt-1 break-words text-[11px] text-slate-600">{render(footer)}</p>}
      {children}
    </div>
    {dynamic && <p className="mt-2">Braced values depend on earlier steps. Missing values are blank when sent.</p>}
  </section>;
}

function ChoiceRows({ choices, onChange, max, titleMax, descriptionMax, noun, prefix, keepOne }: {
  choices: Choice[]; onChange: (choices: Choice[]) => void; max: number; titleMax: number; descriptionMax?: number;
  noun: "Button" | "Choice"; prefix: string; keepOne: boolean;
}) {
  const lower = noun.toLowerCase();
  const set = (index: number, change: Partial<Choice>) => onChange(choices.map((item, offset) => (offset === index ? { ...item, ...change } : item)));
  const move = (index: number, by: number) => {
    const next = [...choices];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };
  return <fieldset className="min-w-0 space-y-2">
    <legend className="flex w-full items-center justify-between text-xs font-semibold text-[var(--nx-text)]">
      <span>{noun}s</span>
      <span className="font-normal text-[var(--nx-muted)]">{choices.length} of {max} used</span>
    </legend>
    {choices.map((choice, index) => (
      <div key={choice.id ?? index} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-2">
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-semibold text-[var(--nx-text)]">{noun} {index + 1}</span>
          <span className="flex">
            <button type="button" className={small} disabled={index === 0} aria-label={`Move ${lower} ${index + 1} up`} onClick={() => move(index, -1)}><ArrowUp aria-hidden="true" size={14} /></button>
            <button type="button" className={small} disabled={index === choices.length - 1} aria-label={`Move ${lower} ${index + 1} down`} onClick={() => move(index, 1)}><ArrowDown aria-hidden="true" size={14} /></button>
            <button type="button" className={small} disabled={keepOne && choices.length === 1} aria-label={`Remove ${lower} ${index + 1}`} onClick={() => onChange(choices.filter((_, offset) => offset !== index))}><X aria-hidden="true" size={14} /></button>
          </span>
        </div>
        <LimitedText label="Title" ariaLabel={`${noun} ${index + 1} title`} value={text(choice.title)} max={titleMax} placeholder={`${noun} ${index + 1}`} onChange={(title) => set(index, { title })} />
        {descriptionMax && <div className="mt-1.5"><LimitedText label="Description (optional)" ariaLabel={`${noun} ${index + 1} description`} value={text(choice.description)} max={descriptionMax} onChange={(description) => set(index, { description })} /></div>}
      </div>
    ))}
    <button type="button" disabled={choices.length >= max} className="nx-workspace-button min-h-9 w-full justify-center rounded-lg px-3 text-xs"
      onClick={() => onChange([...choices, { id: nextChoiceId(prefix, choices.map(({ id }) => id)), title: `${noun} ${choices.length + 1}` }])}>
      <Plus aria-hidden="true" size={14} /> {choices.length >= max ? `WhatsApp allows up to ${max}` : `Add ${lower}`}
    </button>
  </fieldset>;
}

function WaitToggle({ branching, noun, onChange }: { branching: boolean; noun: string; onChange: (value: boolean) => void }) {
  return <div className="rounded-lg border border-[var(--nx-border)] p-2.5">
    <label className="flex items-start gap-2 text-xs font-medium text-[var(--nx-text)]">
      <input type="checkbox" className="mt-0.5" checked={branching} onChange={(event) => onChange(event.target.checked)} />
      Wait for a reply and use separate paths
    </label>
    <p className="mt-1 text-xs text-[var(--nx-muted)]">
      {branching ? `Each ${noun} opens its own path. Choose the paths below or on the canvas.` : "The bot sends this and continues straight away."} Changing this clears the step’s outgoing connections.
    </p>
  </div>;
}

export function ButtonsForm({ config, patch }: { config: Config; patch: Patch }) {
  const limits = WA_LIMITS.buttons;
  const body = text(config.body);
  const buttons = readChoices(config.buttons);
  const branching = config.waitForButtonReply === true;
  return <div className="space-y-3">
    <CustomerBubble text={body} header={text(config.header)} footer={text(config.footer)} dynamicText={buttons.map((button) => button.title ?? "").join(" ")}>
      {buttons.slice(0, limits.buttons).map((button, index) => text(button.title).trim() && <div key={index} className="mt-2 border-t pt-2 text-center font-medium text-emerald-800">{button.title}</div>)}
    </CustomerBubble>
    <LimitedText label="Body text" value={body} max={limits.bodyText} rows={3} onChange={(value) => patch({ body: value })} />
    <ChoiceRows noun="Button" prefix="btn" choices={buttons} max={limits.buttons} titleMax={limits.buttonTitle} keepOne={branching} onChange={(next) => patch({ buttons: next })} />
    {buttons.length === limits.buttons && <p className="text-xs text-[var(--nx-muted)]">Need more choices? Change the message type to List for up to {WA_LIMITS.list.rowsTotal}.</p>}
    <WaitToggle branching={branching} noun="button" onChange={(wait) => patch(wait
      ? { waitForButtonReply: true, buttons: withUniqueIds(buttons.length ? buttons.slice(0, limits.buttons) : [{ title: "Button 1" }], "btn") }
      : { waitForButtonReply: false })} />
    <HeaderFooter config={config} patch={patch} limits={limits} />
  </div>;
}

export function ListForm({ config, patch }: { config: Config; patch: Patch }) {
  const limits = WA_LIMITS.list;
  const body = text(config.body);
  const label = typeof config.buttonLabel === "string" ? config.buttonLabel : "Menu";
  const rows = readChoices(config.rows);
  const branching = config.waitForButtonReply === true;
  return <div className="space-y-3">
    <CustomerBubble text={body} header={text(config.header)} footer={text(config.footer)} dynamicText={rows.map((row) => `${row.title ?? ""} ${row.description ?? ""}`).join(" ")}>
      <div className="mt-2 flex items-center justify-center gap-1.5 border-t pt-2 font-medium text-emerald-800"><List aria-hidden="true" size={14} />{label.trim() || "Menu"}</div>
      <ul className="mt-2 divide-y rounded-lg border border-slate-200">
        {rows.slice(0, limits.rowsTotal).map((row, index) => text(row.title).trim() && <li key={index} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
          <span className="min-w-0 break-words"><span className="font-medium">{row.title}</span>{text(row.description).trim() && <span className="block text-[11px] text-slate-600">{row.description}</span>}</span>
          <span aria-hidden="true" className="size-3.5 shrink-0 rounded-full border-2 border-slate-400" />
        </li>)}
      </ul>
    </CustomerBubble>
    <LimitedText label="Body text" value={body} max={limits.bodyText} rows={3} onChange={(value) => patch({ body: value })} />
    <LimitedText label="Menu button" ariaLabel="List button label" value={label} max={limits.buttonText} onChange={(value) => patch({ buttonLabel: value })} />
    <ChoiceRows noun="Choice" prefix="row" choices={rows} max={limits.rowsTotal} titleMax={limits.rowTitle} descriptionMax={limits.rowDescription} keepOne={branching} onChange={(next) => patch({ rows: next })} />
    <WaitToggle branching={branching} noun="choice" onChange={(wait) => patch(wait
      ? { waitForButtonReply: true, rows: withUniqueIds(rows.length ? rows.slice(0, limits.rowsTotal) : [{ title: "Choice 1" }], "row") }
      : { waitForButtonReply: false })} />
    <HeaderFooter config={config} patch={patch} limits={limits} />
  </div>;
}

export function LinkButtonForm({ config, patch }: { config: Config; patch: Patch }) {
  const limits = WA_LIMITS.ctaUrl;
  const body = text(config.body);
  const label = typeof config.displayText === "string" ? config.displayText : "Open";
  return <div className="space-y-3">
    <CustomerBubble text={body} header={text(config.header)} footer={text(config.footer)} dynamicText={label}>
      <div className="mt-2 flex items-center justify-center gap-1.5 border-t pt-2 font-medium text-emerald-800"><ExternalLink aria-hidden="true" size={13} />{label.trim() || "Open"}</div>
    </CustomerBubble>
    <LimitedText label="Body text" value={body} max={limits.bodyText} rows={3} onChange={(value) => patch({ body: value })} />
    <LimitedText label="Button text" value={label} max={limits.buttonText} onChange={(value) => patch({ displayText: value })} />
    <label className="block text-xs font-medium text-[var(--nx-text)]">URL
      <input type="url" value={text(config.url)} placeholder="https://example.com/offer" className={field} onChange={(event) => patch({ url: event.target.value })} />
    </label>
    <HeaderFooter config={config} patch={patch} limits={limits} />
  </div>;
}
