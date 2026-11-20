import { FormEvent } from "react";
import { Search, Tag, Trash2 } from "lucide-react";
import { PartnerCoupon } from "./types";

const STATUS_STYLE: Record<PartnerCoupon["effectiveStatus"], string> = {
  ACTIVE: "border-emerald-400/20 bg-emerald-400/10 text-emerald-800",
  DISABLED: "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]",
  SCHEDULED: "border-sky-400/20 bg-sky-400/10 text-sky-300",
  EXPIRED: "border-amber-400/20 bg-amber-400/10 text-amber-800",
  EXHAUSTED: "border-rose-400/20 bg-rose-400/10 text-rose-700",
};

function displayMoney(value: number, currency: string): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function CouponRow({
  busy,
  coupon,
  onDelete,
  onToggle,
}: {
  busy: boolean;
  coupon: PartnerCoupon;
  onDelete: (coupon: PartnerCoupon) => void;
  onToggle: (coupon: PartnerCoupon) => void;
}) {
  const discount =
    coupon.discountType === "PERCENTAGE"
      ? `${coupon.discountValue}%`
      : displayMoney(coupon.discountValue, coupon.currency);
  return (
    <tr className="transition hover:bg-white/[0.025]">
      <td className="px-4 py-4">
        <p className="font-semibold text-[var(--nx-text)]">{coupon.name}</p>
        <code className="mt-1 inline-flex rounded bg-[var(--nx-surface)] px-2 py-0.5 text-xs text-indigo-700">
          {coupon.code}
        </code>
      </td>
      <td className="px-4 py-4">
        <p className="font-semibold text-[var(--nx-text)]">{discount}</p>
        <p className="mt-1 text-xs text-[var(--nx-muted)]">
          Min {displayMoney(coupon.minimumAmount, coupon.currency)}
        </p>
      </td>
      <td className="px-4 py-4 text-[var(--nx-text)]">
        <p>
          {coupon.usageType === "SINGLE_USE" ? "Single use" : "Multiple use"}
        </p>
        <p className="mt-1 text-xs text-[var(--nx-muted)]">
          {coupon.redeemedCount} / {coupon.maxRedemptions ?? "∞"} redeemed
        </p>
      </td>
      <td className="px-4 py-4 text-xs text-[var(--nx-muted)]">
        <p>
          {coupon.startsAt
            ? new Date(coupon.startsAt).toLocaleString()
            : "Starts now"}
        </p>
        <p className="mt-1">
          {coupon.expiresAt
            ? `Ends ${new Date(coupon.expiresAt).toLocaleString()}`
            : "No expiry"}
        </p>
      </td>
      <td className="px-4 py-4">
        <span
          className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_STYLE[coupon.effectiveStatus]}`}
        >
          {coupon.effectiveStatus}
        </span>
      </td>
      <td className="px-4 py-4">
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggle(coupon)}
            className="rounded-lg border border-[var(--nx-border)] px-3 py-2 text-xs font-semibold text-[var(--nx-text)] transition hover:bg-[var(--nx-surface-raised)] disabled:opacity-50"
          >
            {coupon.status === "ACTIVE" ? "Disable" : "Activate"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDelete(coupon)}
            aria-label={`Delete ${coupon.code}`}
            className="rounded-lg border border-rose-500/20 p-2 text-rose-700 transition hover:bg-rose-500/10 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}

interface CouponTableProps {
  busy: boolean;
  coupons: PartnerCoupon[];
  loading: boolean;
  search: string;
  onDelete: (coupon: PartnerCoupon) => void;
  onSearch: (event: FormEvent<HTMLFormElement>) => void;
  onSearchChange: (value: string) => void;
  onToggle: (coupon: PartnerCoupon) => void;
}

export function CouponTable(props: CouponTableProps) {
  const body = props.loading ? (
    <div className="p-10 text-center text-sm text-[var(--nx-muted)]">
      Loading coupons…
    </div>
  ) : props.coupons.length === 0 ? (
    <div className="p-12 text-center">
      <Tag className="mx-auto h-8 w-8 text-[var(--nx-muted)]" />
      <p className="mt-3 text-sm font-semibold text-[var(--nx-text)]">
        No coupons found
      </p>
      <p className="mt-1 text-xs text-[var(--nx-muted)]">
        Create a bounded offer for partner-led acquisition.
      </p>
    </div>
  ) : (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] text-left text-sm">
        <thead className="bg-[var(--nx-surface)] text-xs uppercase tracking-wider text-[var(--nx-muted)]">
          <tr>
            <th className="px-4 py-3">Coupon</th>
            <th className="px-4 py-3">Discount</th>
            <th className="px-4 py-3">Usage</th>
            <th className="px-4 py-3">Schedule</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--nx-border)]">
          {props.coupons.map((coupon) => (
            <CouponRow
              key={coupon.id}
              busy={props.busy}
              coupon={coupon}
              onDelete={props.onDelete}
              onToggle={props.onToggle}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <section className="overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-xl shadow-black/5">
      <div className="flex flex-col justify-between gap-3 border-b border-[var(--nx-border)] p-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
          <Tag className="h-4 w-4 text-indigo-700" />
          {props.coupons.length} configured offers
        </div>
        <form onSubmit={props.onSearch} className="relative flex sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--nx-muted)]" />
          <label className="sr-only" htmlFor="coupon-search">
            Search coupons
          </label>
          <input
            id="coupon-search"
            value={props.search}
            onChange={(event) => props.onSearchChange(event.target.value)}
            placeholder="Search name or code"
            className="min-h-12 w-full rounded-l-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] py-2 pl-9 pr-3 text-sm text-[var(--nx-text)] outline-none focus:border-indigo-400"
          />
          <button
            type="submit"
            className="rounded-r-lg border border-l-0 border-[var(--nx-border)] px-3 text-xs font-semibold text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"
          >
            Search
          </button>
        </form>
      </div>
      {body}
    </section>
  );
}
