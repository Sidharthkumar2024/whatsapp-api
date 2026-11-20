"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { CouponForm } from "./CouponForm";
import { CouponTable } from "./CouponTable";
import {
  CouponList,
  DraftCoupon,
  EMPTY_DRAFT,
  minorFromDisplay,
  PartnerCoupon,
} from "./types";

function couponPayload(draft: DraftCoupon) {
  return {
    name: draft.name,
    code: draft.code,
    usageType: draft.usageType,
    discountType: draft.discountType,
    discountValue:
      draft.discountType === "PERCENTAGE"
        ? Number(draft.discountValue)
        : minorFromDisplay(draft.discountValue),
    currency: "INR",
    minimumAmount: minorFromDisplay(draft.minimumAmount),
    maxDiscountAmount:
      draft.discountType === "PERCENTAGE" && draft.maxDiscountAmount
        ? minorFromDisplay(draft.maxDiscountAmount)
        : null,
    maxRedemptions: draft.maxRedemptions ? Number(draft.maxRedemptions) : null,
    status: "ACTIVE",
    startsAt: draft.startsAt ? new Date(draft.startsAt).toISOString() : null,
    expiresAt: draft.expiresAt ? new Date(draft.expiresAt).toISOString() : null,
  };
}

export default function PartnerCouponsPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });
  const [coupons, setCoupons] = useState<PartnerCoupon[]>([]);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<DraftCoupon>(EMPTY_DRAFT);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingRows, setLoadingRows] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCoupons = useCallback(async () => {
    setLoadingRows(true);
    setError(null);
    try {
      const searchQuery = query ? `?search=${encodeURIComponent(query)}` : "";
      const data = await api.get<CouponList>(
        `/api/v1/partner/coupons${searchQuery}`,
      );
      setCoupons(data.items);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Could not load coupons.",
      );
    } finally {
      setLoadingRows(false);
    }
  }, [query]);

  useEffect(() => {
    if (user) void loadCoupons();
  }, [loadCoupons, user]);

  async function createCoupon(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.post<PartnerCoupon>(
        "/api/v1/partner/coupons",
        couponPayload(draft),
      );
      setDraft(EMPTY_DRAFT);
      setShowCreate(false);
      setNotice("Coupon created and ready for validated subscription quotes.");
      await loadCoupons();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not create coupon.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function toggleCoupon(coupon: PartnerCoupon) {
    setBusy(true);
    setError(null);
    try {
      await api.patch<PartnerCoupon>(`/api/v1/partner/coupons/${coupon.id}`, {
        status: coupon.status === "ACTIVE" ? "DISABLED" : "ACTIVE",
      });
      await loadCoupons();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not update coupon.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function removeCoupon(coupon: PartnerCoupon) {
    if (!window.confirm(`Delete coupon ${coupon.code}? This cannot be undone.`))
      return;
    setBusy(true);
    setError(null);
    try {
      await api.delete<{ deleted: boolean }>(
        `/api/v1/partner/coupons/${coupon.id}`,
      );
      setNotice("Coupon deleted.");
      await loadCoupons();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Could not delete coupon.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading coupons…</div>;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-indigo-700">
              Revenue controls
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-[var(--nx-text)]">
              Coupons
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-[var(--nx-muted)]">
              Create audited subscription offers with bounded discounts,
              activation windows, and usage limits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCreate((value) => !value)}
            className="min-h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0b8560] px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-black/5 transition hover:bg-[#0b7454]"
          >
            <Plus className="h-4 w-4" /> New coupon
          </button>
        </header>
        {notice ? (
          <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-800">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        ) : null}
        {showCreate ? (
          <CouponForm
            busy={busy}
            draft={draft}
            onCancel={() => setShowCreate(false)}
            onChange={(key, value) =>
              setDraft((current) => ({ ...current, [key]: value }))
            }
            onSubmit={createCoupon}
          />
        ) : null}
        <CouponTable
          busy={busy}
          coupons={coupons}
          loading={loadingRows}
          search={search}
          onDelete={(coupon) => void removeCoupon(coupon)}
          onSearch={(event) => {
            event.preventDefault();
            setQuery(search.trim());
          }}
          onSearchChange={setSearch}
          onToggle={(coupon) => void toggleCoupon(coupon)}
        />
      </div>
    </PartnerShell>
  );
}
