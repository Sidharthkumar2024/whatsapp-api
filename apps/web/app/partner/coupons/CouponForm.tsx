import { FormEvent } from "react";
import { DiscountType, DraftCoupon } from "./types";

const INPUT_CLASS =
  "mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-indigo-400";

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
      <label className="text-xs font-semibold text-slate-300">
        Offer name
        <input
          required
          value={draft.name}
          onChange={(event) => onChange("name", event.target.value)}
          placeholder="Annual launch offer"
          className={INPUT_CLASS}
        />
      </label>
      <label className="text-xs font-semibold text-slate-300">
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
      <label className="text-xs font-semibold text-slate-300">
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
      <label className="text-xs font-semibold text-slate-300">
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
      <label className="text-xs font-semibold text-slate-300">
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
      <label className="text-xs font-semibold text-slate-300">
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
      <label className="text-xs font-semibold text-slate-300">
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
        <label className="text-xs font-semibold text-slate-300">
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
      <label className="text-xs font-semibold text-slate-300">
        Starts at
        <input
          type="datetime-local"
          value={draft.startsAt}
          onChange={(event) => onChange("startsAt", event.target.value)}
          className={INPUT_CLASS}
        />
      </label>
      <label className="text-xs font-semibold text-slate-300">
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
      className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 shadow-xl shadow-slate-950/20 md:grid-cols-2 xl:grid-cols-4"
    >
      <OfferFields draft={draft} onChange={onChange} />
      <UsageFields draft={draft} onChange={onChange} />
      <ScheduleFields draft={draft} onChange={onChange} />
      <div className="flex items-end gap-2 md:col-span-2 xl:col-span-4">
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-50"
        >
          {busy ? "Creating…" : "Create coupon"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-slate-800"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
