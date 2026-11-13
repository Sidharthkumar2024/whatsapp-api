"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { api } from "../lib/api";
import { INBOX_ACTION_BUTTON } from "../lib/inboxStyles";
import { platformAppHref } from "../lib/platformOrigins";

interface CustomerActivity {
  orders: { id: string; status: string; total: number; currency: string }[] | null;
  appointments: { id: string; status: string; scheduledAt: string; service: { name: string } }[];
  deals: { id: string; status: string; title: string }[];
}

function statusLabel(value: string) {
  return value.toLowerCase().replaceAll("_", " ");
}

function ActivitySection({ title, href, items }: { title: string; href: string; items: ReactNode[] }) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        <a href={platformAppHref(href)} className={INBOX_ACTION_BUTTON}>
          All {title.toLowerCase()}
          <ArrowRight aria-hidden="true" className="size-3.5" />
        </a>
      </div>
      {items.length ? <ul className="space-y-1.5">{items}</ul> : <p className="text-slate-500 dark:text-slate-300">None for this contact.</p>}
    </section>
  );
}

export function InboxCustomerActivity({ conversationId }: { conversationId: string }) {
  const [open, setOpen] = useState(false);
  const [activity, setActivity] = useState<CustomerActivity | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void api.get<CustomerActivity>(`/api/v1/conversations/${conversationId}/customer-activity`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setActivity(result);
          setError(null);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load customer activity.");
      });
    return () => controller.abort();
  }, [conversationId, open]);

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)} className="group border-b border-[#e9edef] p-4 text-xs dark:border-[#2a3942]">
      <summary className="nx-home-disclosure !min-h-9 justify-between px-2 text-xs">
        Customer activity
        <ChevronDown aria-hidden="true" className="nx-home-chevron group-open:rotate-180" />
      </summary>
      {error ? <p role="alert" className="mt-3 text-red-600 dark:text-red-300">{error}</p> : activity ? (
        <div className="mt-3 space-y-3">
          {activity.orders && <ActivitySection title="Orders" href="/commerce/orders" items={activity.orders.map((order) => (
            <li key={order.id}>{order.currency} {(order.total / 100).toFixed(2)} · {statusLabel(order.status)}</li>
          ))} />}
          <ActivitySection title="Appointments" href="/appointments" items={activity.appointments.map((appointment) => (
            <li key={appointment.id}>{appointment.service.name} · {new Date(appointment.scheduledAt).toLocaleString()} · {statusLabel(appointment.status)}</li>
          ))} />
          <ActivitySection title="Deals" href="/leads" items={activity.deals.map((deal) => (
            <li key={deal.id}>{deal.title} · {statusLabel(deal.status)}</li>
          ))} />
        </div>
      ) : open ? <p role="status" className="mt-3">Loading recent activity…</p> : null}
    </details>
  );
}
