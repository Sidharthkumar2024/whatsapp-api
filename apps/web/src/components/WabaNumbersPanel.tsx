"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { api, ApiClientError } from "../lib/api";

// Multi-number inbox (T-035): manage the extra WABA numbers behind the
// shared inbox. The primary number is mirrored here (read-only badge) and
// cannot be removed/disabled; extra numbers can carry their own token.

interface WabaNumber {
  id: string;
  phoneNumberId: string;
  displayPhoneNumber: string | null;
  label: string | null;
  wabaId: string | null;
  isPrimary: boolean;
  status: string;
  hasOwnToken: boolean;
  createdAt: string;
}

const emptyForm = {
  phoneNumberId: "",
  displayPhoneNumber: "",
  label: "",
  accessToken: "",
};

export function WabaNumbersPanel() {
  const [numbers, setNumbers] = useState<WabaNumber[] | null>(null);
  const [capacity, setCapacity] = useState<{ limit: number | null; used: number } | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const [data, entitlement] = await Promise.all([
        api.get<WabaNumber[]>("/api/v1/whatsapp/numbers"),
        api.get<{ limit: number | null; used: number }>("/api/v1/whatsapp/numbers/capacity").catch(() => null),
      ]);
      setNumbers(data);
      setCapacity(entitlement);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load numbers.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.post("/api/v1/whatsapp/numbers", {
        phoneNumberId: form.phoneNumberId.trim(),
        displayPhoneNumber: form.displayPhoneNumber.trim() || null,
        label: form.label.trim() || null,
        accessToken: form.accessToken.trim() || null,
      });
      setForm({ ...emptyForm });
      setAdding(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to add number.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(n: WabaNumber) {
    setError(null);
    try {
      await api.patch(`/api/v1/whatsapp/numbers/${n.id}`, {
        status: n.status === "ACTIVE" ? "DISABLED" : "ACTIVE",
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update number.");
    }
  }

  async function remove(n: WabaNumber) {
    if (!window.confirm(`Remove ${n.label || n.displayPhoneNumber || n.phoneNumberId}? Conversations on it fall back to the primary number.`)) {
      return;
    }
    setError(null);
    try {
      await api.delete(`/api/v1/whatsapp/numbers/${n.id}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to remove number.");
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Inbox numbers</h2>
          <p className="mt-1 text-xs text-slate-500">
            Run multiple WhatsApp numbers behind one inbox. Each conversation
            replies from the number it arrived on.
          </p>
          {capacity?.limit != null && (
            <p className="mt-2 text-xs text-slate-600">{capacity.used} of {capacity.limit} connected WhatsApp numbers on your plan</p>
          )}
        </div>
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="shrink-0 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
          >
            Add number
          </button>
        )}
      </div>

      {error && (
        <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {adding && (
        <form onSubmit={onAdd} className="mt-4 grid gap-3 rounded-md border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-600">
            Phone number ID <span className="text-red-500">*</span>
            <input
              value={form.phoneNumberId}
              onChange={(e) => setForm({ ...form, phoneNumberId: e.target.value })}
              required
              placeholder="Meta phone_number_id"
              className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Display phone
            <input
              value={form.displayPhoneNumber}
              onChange={(e) => setForm({ ...form, displayPhoneNumber: e.target.value })}
              placeholder="+91 98765 43210"
              className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Label
            <input
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              placeholder="Sales / Support"
              className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Access token
            <input
              type="password"
              value={form.accessToken}
              onChange={(e) => setForm({ ...form, accessToken: e.target.value })}
              placeholder="Leave blank to reuse primary token"
              className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
            />
          </label>
          <div className="flex items-center gap-2 sm:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
            >
              {busy ? "Adding…" : "Save number"}
            </button>
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                setForm({ ...emptyForm });
                setError(null);
              }}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="mt-4 overflow-hidden rounded-md border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Number</th>
              <th className="px-3 py-2 font-medium">Phone number ID</th>
              <th className="px-3 py-2 font-medium">Token</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {numbers === null && (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                  Loading…
                </td>
              </tr>
            )}
            {numbers?.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                  No numbers configured yet.
                </td>
              </tr>
            )}
            {numbers?.map((n) => (
              <tr key={n.id} className="text-slate-700">
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">
                      {n.label || n.displayPhoneNumber || n.phoneNumberId}
                    </span>
                    {n.isPrimary && (
                      <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                        Primary
                      </span>
                    )}
                  </div>
                  {n.displayPhoneNumber && n.label && (
                    <div className="text-[11px] text-slate-400">{n.displayPhoneNumber}</div>
                  )}
                </td>
                <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                  {n.phoneNumberId}
                </td>
                <td className="px-3 py-2 text-slate-500">
                  {n.hasOwnToken ? "Own token" : "Primary token"}
                </td>
                <td className="px-3 py-2">
                  <span
                    className={
                      n.status === "ACTIVE"
                        ? "rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
                        : "rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                    }
                  >
                    {n.status}
                  </span>
                </td>
                <td className="px-3 py-2 text-right">
                  {n.isPrimary ? (
                    <span className="text-[11px] text-slate-400">Managed above</span>
                  ) : (
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => toggleStatus(n)}
                        className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                      >
                        {n.status === "ACTIVE" ? "Disable" : "Enable"}
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(n)}
                        className="rounded-md border border-red-200 px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
