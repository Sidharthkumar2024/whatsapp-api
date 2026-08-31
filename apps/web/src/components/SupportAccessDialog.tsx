"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, KeyRound, Loader2, ShieldCheck, X } from "lucide-react";
import { ApiClientError, startCustomerPinSupportAccess } from "../lib/api";

export interface SupportAccessCustomer {
  id: string;
  name: string;
  adminEmail?: string | null;
}

export function SupportAccessDialog({
  customer,
  onClose,
}: {
  customer: SupportAccessCustomer | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [reason, setReason] = useState("Customer requested WhatsApp support");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPin("");
    setReason("Customer requested WhatsApp support");
    setError(null);
  }, [customer?.id]);

  useEffect(() => {
    if (!customer) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [busy, customer, onClose]);

  if (!customer) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!customer || busy) return;
    setBusy(true);
    setError(null);
    try {
      await startCustomerPinSupportAccess({
        targetTenantId: customer.id,
        pin,
        reason: reason.trim(),
      });
      router.push("/dashboard/inbox");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ApiClientError
          ? caught.message
          : "Could not open the customer workspace. Please retry.",
      );
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#12121a]/55 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="w-full max-w-lg overflow-hidden rounded-[24px] border border-white/70 bg-white shadow-[0_32px_90px_rgba(18,18,26,.24)]"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#ececf1] bg-gradient-to-br from-[#f8f7ff] to-white px-6 py-5">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#eeedff] text-[#5147c3]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="nx-mono text-[10px] font-bold">
                Customer-approved access
              </p>
              <h2
                id={titleId}
                className="mt-1 text-xl font-bold tracking-tight text-[#17171f]"
              >
                Open {customer.name}
              </h2>
              <p
                id={descriptionId}
                className="mt-1 text-sm leading-6 text-[#6c6c78]"
              >
                Ask the customer for the six-digit PIN shown in their Security
                &amp; Support settings.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="nx-icon-button"
            aria-label="Close customer access dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <form onSubmit={submit} className="space-y-5 px-6 py-6">
          <div className="rounded-2xl border border-[#e4e4eb] bg-[#f8f8fb] p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#33333d]">
              <KeyRound className="h-4 w-4 text-[#5c52d6]" />
              One-time support PIN
            </div>
            <input
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              value={pin}
              onChange={(event) =>
                setPin(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              aria-label="Six-digit customer support PIN"
              placeholder="000000"
              className="nx-input mt-3 h-14 text-center font-mono text-2xl font-bold tracking-[0.42em]"
              required
            />
            <p className="mt-2 text-xs leading-5 text-[#777783]">
              The PIN expires in 10 minutes, locks after five failed attempts,
              and disappears after one successful use.
            </p>
          </div>

          <label className="block text-sm font-semibold text-[#33333d]">
            Support reason
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              minLength={3}
              maxLength={280}
              rows={3}
              className="nx-input mt-2 min-h-24 resize-none py-3 font-normal"
              placeholder="Describe the customer issue for the audit log"
              required
            />
          </label>

          {customer.adminEmail ? (
            <p className="rounded-xl border border-[#e4e4eb] bg-white px-3 py-2 text-xs text-[#6c6c78]">
              Workspace owner:{" "}
              <span className="font-semibold text-[#33333d]">
                {customer.adminEmail}
              </span>
            </p>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </div>
          ) : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="nx-button nx-button-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || pin.length !== 6 || reason.trim().length < 3}
              className="nx-button nx-button-primary"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowUpRight className="h-4 w-4" />
              )}
              {busy ? "Verifying…" : "Verify & open workspace"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
