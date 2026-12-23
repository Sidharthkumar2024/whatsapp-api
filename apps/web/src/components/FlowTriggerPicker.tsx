"use client";

// The "what starts this bot" menu: triggers grouped by where they come from,
// with one plain line each. Only the group in use starts open.

import { useState } from "react";
import { CalendarClock, ChevronDown, MessageCircle, ShoppingBag, UserPlus, Webhook, Zap, type LucideIcon } from "lucide-react";

export interface TriggerOption { value: string; label: string; hint: string }
export interface TriggerGroup { key: string; label: string; triggers: readonly TriggerOption[] }

const ICONS: Record<string, LucideIcon> = {
  chat: MessageCircle, people: UserPlus, shop: ShoppingBag, time: CalendarClock, systems: Webhook,
};

export function FlowTriggerPicker({ groups, value, onChoose }: {
  groups: readonly TriggerGroup[]; value: string; onChoose: (value: string) => void;
}) {
  const current = groups.find((group) => group.triggers.some((item) => item.value === value));
  const selected = current?.triggers.find((item) => item.value === value);
  const [open, setOpen] = useState<string | null>(current?.key ?? groups[0]?.key ?? null);

  return <div className="space-y-2">
    <div className="flex items-start gap-2 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] px-3 py-2.5">
      <Zap size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--ag-green-strong)]" />
      <div className="min-w-0">
        <p className="text-[11px] text-[var(--nx-muted)]">Starts when</p>
        <p className="break-words text-sm font-semibold text-[var(--nx-text)]">{selected?.label ?? value}</p>
      </div>
    </div>
    <div role="group" aria-label="Triggers" className="divide-y divide-[var(--nx-border)] overflow-hidden rounded-xl border border-[var(--nx-border)]">
      {groups.map((group) => {
        const Icon = ICONS[group.key] ?? Zap;
        const expanded = open === group.key;
        return <div key={group.key}>
          <button type="button" aria-expanded={expanded} aria-controls={`trigger-group-${group.key}`} onClick={() => setOpen(expanded ? null : group.key)}
            className="flex min-h-11 w-full items-center gap-2 px-3 text-start text-xs font-semibold text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]">
            <Icon size={15} aria-hidden="true" className="shrink-0 text-[var(--ag-green-strong)]" />
            <span className="min-w-0 flex-1">{group.label}</span>
            <span className="text-[11px] font-normal text-[var(--nx-muted)]">{group.triggers.length}</span>
            <ChevronDown size={15} aria-hidden="true" className={`shrink-0 text-[var(--nx-muted)] transition-transform motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`} />
          </button>
          <div id={`trigger-group-${group.key}`} hidden={!expanded} className="space-y-1 px-1.5 pb-1.5">
            {group.triggers.map((item) => {
              const active = item.value === value;
              return <button key={item.value} type="button" aria-pressed={active} aria-label={item.label} aria-describedby={`trigger-hint-${item.value}`} onClick={() => onChoose(item.value)}
                className={`flex min-h-11 w-full items-start gap-2 rounded-lg px-2 py-1.5 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] ${active ? "bg-[var(--nx-live-soft)]" : "hover:bg-[var(--nx-surface-raised)]"}`}>
                <span aria-hidden="true" className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2 ${active ? "border-[var(--ag-green-strong)]" : "border-[var(--nx-border-strong)]"}`}>{active && <span className="size-1.5 rounded-full bg-[var(--ag-green-strong)]" />}</span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-[var(--nx-text)]">{item.label}</span>
                  <span id={`trigger-hint-${item.value}`} className="block text-[11px] leading-4 text-[var(--nx-muted)]">{item.hint}</span>
                </span>
              </button>;
            })}
          </div>
        </div>;
      })}
    </div>
  </div>;
}
