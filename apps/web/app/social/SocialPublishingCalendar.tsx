"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { addCalendarDays, localCalendarDate, localDateKey, scheduledDateKey } from "./social-calendar";

interface CalendarPost {
  id: string;
  title?: string | null;
  captionPreview: string;
  locationId?: string | null;
  scheduledAt: string | null;
  status: string;
  targets?: Array<{ platform: string }>;
}

const button = "nx-workspace-button min-h-11 px-3 text-sm font-semibold";
const longDate = (day: string) => localCalendarDate(day)!.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
const shortDate = (day: string) => localCalendarDate(day)!.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const postTime = (timestamp: string) => new Date(timestamp).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const statusTone = (status: string) => status === "FAILED" ? "nx-action-danger" : status === "PUBLISHED" ? "nx-action-positive" : status === "PUBLISHING" || status === "PROCESSING" ? "nx-action-warning" : "text-[var(--nx-muted)]";
const postStatusLabel = (post: CalendarPost) => post.status === "PUBLISHED" && post.targets?.some(target => target.platform === "YOUTUBE")
  ? "Uploaded" : post.status.charAt(0) + post.status.slice(1).toLowerCase();

export function SocialPublishingCalendar({ posts, start, onStartChange, selectedDay, onCompose, disabled, onPreview }: {
  posts: CalendarPost[];
  start: string;
  onStartChange: (day: string) => void;
  selectedDay: string | null;
  onCompose: (day: string) => void;
  disabled: boolean;
  onPreview?: (id: string) => void;
}) {
  const today = localDateKey(new Date());
  const last = addCalendarDays(start, 29);
  const days = Array.from({ length: 30 }, (_, index) => addCalendarDays(start, index));
  const [focusedDay, setFocusedDay] = useState(start);
  const [inspectedDay, setInspectedDay] = useState<string | null>(null);
  const dateButtons = useRef(new Map<string, HTMLButtonElement>());
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const byDay = new Map<string, CalendarPost[]>();
  for (const post of posts) {
    const day = scheduledDateKey(post.scheduledAt);
    if (day && day >= start && day <= last) byDay.set(day, [...(byDay.get(day) ?? []), post]);
  }
  for (const items of byDay.values()) items.sort((first, second) => (first.scheduledAt ?? "").localeCompare(second.scheduledAt ?? ""));
  const leadingDays = localCalendarDate(start)!.getDay();
  const slots: Array<string | null> = [...Array<string | null>(leadingDays).fill(null), ...days];
  while (slots.length % 7) slots.push(null);
  const rows = Array.from({ length: slots.length / 7 }, (_, index) => slots.slice(index * 7, index * 7 + 7));
  const tabDay = days.includes(focusedDay) ? focusedDay : days.includes(today) ? today : start;
  const detailsDay = inspectedDay && days.includes(inspectedDay) ? inspectedDay : selectedDay && days.includes(selectedDay) ? selectedDay : null;
  const shownCount = [...byDay.values()].reduce((total, items) => total + items.length, 0);

  function moveStart(day: string) {
    onStartChange(day);
    setFocusedDay(day);
    setInspectedDay(null);
  }

  function navigateDate(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next: string;
    if (event.key === "Home") next = addCalendarDays(day, -localCalendarDate(day)!.getDay());
    else if (event.key === "End") next = addCalendarDays(day, 6 - localCalendarDate(day)!.getDay());
    else if (event.key in offsets) next = addCalendarDays(day, offsets[event.key]);
    else return;
    event.preventDefault();
    if (next < start) next = start;
    if (next > last) next = last;
    setFocusedDay(next);
    dateButtons.current.get(next)?.focus();
  }

  return (
    <section aria-labelledby="social-calendar-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="social-calendar-heading" className="flex items-center gap-2 font-semibold text-[var(--nx-text)]"><CalendarDays aria-hidden="true" className="size-5" />30-day publishing calendar</h3>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">{shortDate(start)} – {shortDate(last)} · {shownCount} saved {shownCount === 1 ? "post" : "posts"}</p>
        </div>
        <div role="group" aria-label="Calendar navigation" className="flex flex-wrap gap-2">
          <button type="button" className={button} aria-label="Previous 30 days" onClick={() => moveStart(addCalendarDays(start, -30))}><ChevronLeft aria-hidden="true" className="size-4" />Previous</button>
          <button type="button" className={button} onClick={() => moveStart(today)}>Today</button>
          <button type="button" className={button} aria-label="Next 30 days" onClick={() => moveStart(addCalendarDays(start, 30))}>Next<ChevronRight aria-hidden="true" className="size-4" /></button>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Calendar starts on
          <input type="date" className="nx-workspace-field min-h-11" value={start} onChange={event => {
            if (localCalendarDate(event.target.value)) moveStart(event.target.value);
          }} />
        </label>
        <p id="social-calendar-help" className="max-w-xl text-xs leading-5 text-[var(--nx-muted)]">Time zone: {zone} (your browser). Select a date to prepare a post; nothing is saved until you choose Schedule post. Unscheduled drafts stay in List. Use arrow keys to move between dates; scroll sideways on small screens.</p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-[var(--nx-border)]">
        <table role="grid" aria-label="30-day publishing dates" aria-describedby="social-calendar-help" className="w-full min-w-[28rem] table-fixed border-collapse text-left">
          <thead className="bg-[var(--nx-surface-raised)]">
            <tr>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map(day => <th key={day} scope="col" className="p-2 text-center text-xs font-semibold text-[var(--nx-muted)]"><abbr className="no-underline" title={day}>{day.slice(0, 3)}</abbr></th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => <tr key={index}>{row.map((day, column) => {
              if (!day) return <td key={`empty-${column}`} className="border-t border-[var(--nx-border)] bg-[var(--nx-surface-raised)]/30" />;
              const items = byDay.get(day) ?? [];
              const selected = selectedDay === day;
              const date = localCalendarDate(day)!;
              return <td key={day} role="gridcell" aria-selected={selected} className="min-w-0 border-t border-[var(--nx-border)] p-1 align-top">
                <button type="button" ref={node => { if (node) dateButtons.current.set(day, node); else dateButtons.current.delete(day); }}
                  tabIndex={day === tabDay ? 0 : -1} onFocus={() => setFocusedDay(day)} onKeyDown={event => navigateDate(event, day)}
                  aria-current={day === today ? "date" : undefined} aria-pressed={selected}
                  aria-label={`Compose post for ${longDate(day)}${day < today ? " (past date)" : ""}`}
                  disabled={disabled} onClick={() => { setInspectedDay(day); onCompose(day); }}
                  className={`nx-workspace-button min-h-11 w-full justify-between gap-1 px-2 ${selected ? "nx-workspace-button-primary" : ""}`}>
                  <span className="text-xs">{date.getDate() === 1 || day === start ? date.toLocaleDateString(undefined, { month: "short" }) + " " : ""}{date.getDate()}</span><Plus aria-hidden="true" className="size-3 shrink-0" />
                </button>
                {items.length > 0 && <button type="button" className="nx-workspace-button mt-1 min-h-11 w-full min-w-0 flex-col items-start gap-1 px-1.5 text-left text-[10px] leading-4" aria-label={`View ${items.length} ${items.length === 1 ? "post" : "posts"} on ${longDate(day)}`} onClick={() => setInspectedDay(day)}>
                  {items.slice(0, 2).map(post => <span key={post.id} className="block w-full min-w-0"><time dateTime={post.scheduledAt!} className="block truncate font-semibold">{postTime(post.scheduledAt!)}</time><span className="block truncate">{post.title || post.captionPreview || "Untitled post"}</span><span className={statusTone(post.status)}>{postStatusLabel(post)}</span></span>)}
                  {items.length > 2 && <span className="font-semibold">+{items.length - 2} more</span>}
                </button>}
              </td>;
            })}</tr>)}
          </tbody>
        </table>
      </div>
      {detailsDay && <section aria-label={`Saved posts on ${longDate(detailsDay)}`} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
        <h4 className="font-semibold text-[var(--nx-text)]">{longDate(detailsDay)}</h4>
        {(byDay.get(detailsDay) ?? []).length ? <ul className="mt-2 space-y-3">{byDay.get(detailsDay)!.map(post => (
          <li key={post.id} className="min-w-0 text-sm">
            <p className="break-words font-medium text-[var(--nx-text)]">{post.title || post.captionPreview || "Untitled post"}</p>
            {post.title && post.captionPreview && <p className="mt-1 break-words text-[var(--nx-muted)]">{post.captionPreview}</p>}
            <p className="mt-1 flex flex-wrap gap-x-2 text-xs">
              <time dateTime={post.scheduledAt!}>{postTime(post.scheduledAt!)}</time>
              <span className={statusTone(post.status)}>{postStatusLabel(post)}</span>
              {post.locationId && <span className="break-all text-[var(--nx-muted)]">Location ID {post.locationId}</span>}
            </p>
            {onPreview && <button type="button" className={`${button} mt-2`} disabled={disabled} onClick={() => onPreview(post.id)}>Preview post</button>}
          </li>
        ))}</ul>
          : <p className="mt-2 text-sm text-[var(--nx-muted)]">No saved posts match the current filters on this day.</p>}
      </section>}
    </section>
  );
}
