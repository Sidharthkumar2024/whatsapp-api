"use client";

import { useEffect, useId, useState } from "react";
import { api } from "../lib/api";
import type { InboxNumberOption } from "./WhatsAppInbox";

export function GrowthNumberField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const inputId = useId();
  const [numbers, setNumbers] = useState<InboxNumberOption[]>([]);
  const selectedId = numbers.find(({ displayPhoneNumber }) => displayPhoneNumber === value)?.id ?? "";

  useEffect(() => {
    const controller = new AbortController();
    void api.get<InboxNumberOption[]>("/api/v1/whatsapp/numbers", { signal: controller.signal })
      .then((options) => {
        if (!controller.signal.aborted) {
          setNumbers(options.filter(({ status, displayPhoneNumber }) => status === "ACTIVE" && displayPhoneNumber));
        }
      })
      .catch(() => { /* Manual entry remains available. */ });
    return () => controller.abort();
  }, []);

  return (
    <div className="grid gap-2">
      <label htmlFor={inputId} className="text-sm font-medium text-[var(--nx-text)]">WhatsApp number with country code</label>
      {numbers.length > 0 && (
        <select
          aria-label="Use a connected number"
          value={selectedId}
          onChange={(event) => {
            const number = numbers.find(({ id }) => id === event.target.value);
            if (number?.displayPhoneNumber) onChange(number.displayPhoneNumber);
          }}
          className="nx-workspace-field nx-workspace-select min-h-12 w-full"
        >
          <option value="">Choose a connected number</option>
          {numbers.map(({ id, label, displayPhoneNumber }) => (
            <option key={id} value={id}>{[label, displayPhoneNumber].filter(Boolean).join(" · ")}</option>
          ))}
        </select>
      )}
      <input
        id={inputId}
        required
        value={value}
        type="tel"
        autoComplete="tel"
        maxLength={20}
        onChange={(event) => onChange(event.target.value)}
        placeholder="e.g. +91 98765 43210"
        className="nx-workspace-field min-h-12 w-full"
      />
    </div>
  );
}
