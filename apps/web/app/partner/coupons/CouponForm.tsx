import { FormEvent } from "react";
import { DiscountType, DraftCoupon } from "./types";

const INPUT_CLASS =
  "min-h-12 mt-1.5 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2.5 text-sm text-[var(--nx-text)] outline-none focus:border-indigo-400";

interface CouponFormProps {
  busy: boolean;
  draft: DraftCoupon;
  onCancel: () => void;
  onChange: <K extends keyof DraftCoupon>(
    key: K,
    value: DraftCoupon[K],
  ) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

function OfferFields({
  draft,
  onChange,
}: Pick<CouponFormProps, "draft" | "onChange">) {
  return (
    <>
      <label className="text-xs font-semibold text-[var(--nx-text)]">
        Offer name
        <input
          required
          value={draft.name}
          onChange={(event) => onChange("name", event.target.value)}
          placeholder="Annual launch offer"
          className={INPUT_CLASS}
        />
      </label>
      <label className="text-xs font-semibold text-[var(--nx-text)]">
        Coupon code
        <input
          required
          value={draft.code}
          onChange={(event) =>
            onChange("code", event.target.value.toUpperCase())
          }
          placeholder="LAUNCH20"
          className={`${INPUT_CLASS} font-mono uppercase`}
        />
      </label>
      <label className="text-xs font-semibold text-[var(--nx-text)]">
        Discount type
        <select
          value={draft.discountType}
          onChange={(event) =>
            onChange("discountType", event.target.value as DiscountType)
          }
          className={INPUT_CLASS}
        >
          <option value="PERCENTAGE">Percentage</option>
          <option value="FIXED_AMOUNT">Fixed amount</option>
        </select>
      </label>
      <label className="text-xs font-semibold text-[var(--nx-text)]">
        {draft.discountType === "PERCENTAGE" ? "Percentage" : "Amount (₹)"}
        <input
          required
          min="0.01"
          max={draft.discountType === "PERCENTAGE" ? "100" : undefined}
          step={draft.discountType === "PERCENTAGE" ? "1" : "0.01"}
          type="number"
          value={draft.discountValue}
          onChange={(event) => onChange("discountValue", event.target.value)}
          className={INPUT_CLASS}
        />
      </label>
    </>
  );
}

function UsageFields({
  draft,
  onChange,
}: Pick<CouponFormProps, "draft" | "onChange">) {
  return (
    <>
      <label className="text-xs font-semibold text-[var(--nx-text)]">
        Usage type
        <select
          value={draft.usageType}
          onChange={(event) =>
            onChange(
              "usageType",
              event.target.value as DraftCoupon["usageType"],
            )
          }
          className={INPUT_CLASS}
        >
          <option value="MULTI_USE">Multiple use</option>
          <option value="SINGLE_USE">Single use</option>
        </select>
      </label>
      <label className="text-xs font-semibold text-[var(--nx-text)]">
        Minimum order (₹)
        <input
          min="0"
          step="0.01"
          type="number"
          value={draft.minimumAmount}
          onChange={(event) => onChange("minimumAmount", event.target.value)}
          className={INPUT_CLASS}
        />
      </label>
      <label className="text-xs font-semibold text-[var(--nx-text)]">
        Max redemptions
        <input
          min="1"
          step="1"
          type="number"
          value={draft.maxRedemptions}
          onChange={(event) => onChange("maxRedemptions", event.target.value)}
          placeholder="Unlimited"
          className={INPUT_CLASS}
        />
      </label>
      {draft.discountType === "PERCENTAGE" ? (
        <label className="text-xs font-semibold text-[var(--nx-text)]">
          Maximum discount (₹)
          <input
            min="0.01"
            step="0.01"
            type="number"
            value={draft.maxDiscountAmount}
            onChange={(event) =>
              onChange("maxDiscountAmount", event.target.value)
            }
            placeholder="No cap"
            className={INPUT_CLASS}
          />
        </label>
      ) : null}
    </>
  );
}

function ScheduleFields({
  draft,
  onChange,
}: Pick<CouponFormProps, "draft" | "onChange">) {
  return (
    <>
      <label className="text-xs font-semibold text-[var(--nx-text)]">
        Starts at
        <input
          type="datetime-local"
          value={draft.startsAt}
          onChange={(event) => onChange("startsAt", event.target.value)}
          className={INPUT_CLASS}
        />
      </label>
      <label className="text-xs font-semibold text-[var(--nx-text)]">
        Expires at
        <input
          type="datetime-local"
          value={draft.expiresAt}
          onChange={(event) => onChange("expiresAt", event.target.value)}
          className={INPUT_CLASS}
        />
      </label>
    </>
  );
}

export function CouponForm({
  busy,
  draft,
  onCancel,
  onChange,
  onSubmit,
}: CouponFormProps) {
  return (
    <form
      onSubmit={onSubmit}
      className="grid gap-4 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-xl shadow-black/5 md:grid-cols-2 xl:grid-cols-4"
    >
      <OfferFields draft={draft} onChange={onChange} />
      <UsageFields draft={draft} onChange={onChange} />
      <ScheduleFields draft={draft} onChange={onChange} />
      <div className="flex items-end gap-2 md:col-span-2 xl:col-span-4">
        <button
          type="submit"
          disabled={busy}
          className="min-h-12 rounded-lg bg-[#0b8560] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0b7454] disabled:opacity-50"
        >
          {busy ? "Creating…" : "Create coupon"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-[var(--nx-border)] px-4 py-2.5 text-sm font-semibold text-[var(--nx-text)] transition hover:bg-[var(--nx-surface-raised)]"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
