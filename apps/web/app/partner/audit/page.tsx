"use client";

import { useEffect, useState } from "react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface AuditLog {
  id: string;
  action: string;
  resource: string;
  resourceId: string;
  userId: string;
  newValues: Record<string, unknown> | null;
  oldValues: Record<string, unknown> | null;
  createdAt: string;
}

interface AuditResponse {
  logs: AuditLog[];
  pagination: { total: number; limit: number; offset: number };
}

const ACTION_COLORS: Record<string, string> = {
  CREATE: "bg-green-50 text-green-700 border-green-200",
  UPDATE: "bg-blue-50 text-blue-700 border-blue-200",
  DELETE: "bg-red-50 text-red-700 border-red-200",
  LOGIN: "bg-purple-50 text-indigo-700 border-purple-200",
  LOGOUT: "bg-[var(--nx-surface-raised)] text-[var(--nx-text)] border-[var(--nx-border)]",
};

function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default function PartnerAuditPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const [data, setData] = useState<AuditResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [limit, setLimit] = useState(50);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    if (!user) return;
    setBusy(true);
    setError(null);
    api
      .get<AuditResponse>(`/api/v1/partner/audit?limit=${limit}&offset=${offset}`)
      .then((response) => setData(response))
      .catch((e) => setError(e instanceof ApiClientError ? e.message : "Could not load audit logs."))
      .finally(() => setBusy(false));
  }, [user, limit, offset]);

  if (loading || !user) {
    return <div className="p-8 text-sm text-[var(--nx-muted)]">Loading...</div>;
  }

  const hasMore = data ? data.pagination.offset + data.pagination.limit < data.pagination.total : false;

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Audit Log</h1>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">
          Track all changes to your account — who changed what and when.
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {busy && <p className="text-sm text-[var(--nx-muted)]">Loading audit logs…</p>}

      {!busy && data && data.logs.length === 0 && (
        <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-4 py-6 text-center">
          <p className="text-sm text-[var(--nx-muted)]">No audit logs yet.</p>
        </div>
      )}

      {!busy && data && data.logs.length > 0 && (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
            <table className="min-w-[640px] w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)]">
                  <th className="px-4 py-3 text-left font-semibold text-[var(--nx-text)]">When</th>
                  <th className="px-4 py-3 text-left font-semibold text-[var(--nx-text)]">Action</th>
                  <th className="px-4 py-3 text-left font-semibold text-[var(--nx-text)]">Resource</th>
                  <th className="px-4 py-3 text-left font-semibold text-[var(--nx-text)]">Details</th>
                </tr>
              </thead>
              <tbody>
                {data.logs.map((log) => (
                  <tr key={log.id} className="border-b border-[var(--nx-border)] hover:bg-[var(--nx-surface-raised)]">
                    <td className="px-4 py-3 text-[var(--nx-muted)]">{formatDate(log.createdAt)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-full border px-2 py-1 text-xs font-medium ${ACTION_COLORS[log.action] || "bg-[var(--nx-surface-raised)] text-[var(--nx-text)] border-[var(--nx-border)]"}`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-[var(--nx-text)]">{log.resource}</div>
                      <div className="text-xs text-[var(--nx-muted)]">{log.resourceId}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--nx-muted)]">
                      {log.newValues ? (
                        <details className="cursor-pointer">
                          <summary className="font-medium text-[var(--nx-text)]">
                            {Object.keys(log.newValues || {}).length} field(s) changed
                          </summary>
                          <div className="mt-2 space-y-1 rounded-md bg-[var(--nx-surface-raised)] p-2">
                            {Object.entries(log.newValues || {}).map(([key, value]) => (
                              <div key={key} className="text-xs">
                                <span className="font-mono text-[var(--nx-text)]">{key}:</span>{" "}
                                <span className="text-[var(--nx-muted)]">{formatValue(value)}</span>
                              </div>
                            ))}
                          </div>
                        </details>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between">
            <div className="text-sm text-[var(--nx-muted)]">
              Showing {data.pagination.offset + 1} to{" "}
              {Math.min(data.pagination.offset + data.pagination.limit, data.pagination.total)} of{" "}
              {data.pagination.total}
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setOffset(Math.max(0, offset - limit))}
                disabled={offset === 0}
                className="rounded-md border border-[var(--nx-border)] px-3 py-2 text-sm font-medium text-[var(--nx-text)] disabled:opacity-50 hover:bg-[var(--nx-surface-raised)]"
              >
                Previous
              </button>
              <button
                onClick={() => setOffset(offset + limit)}
                disabled={!hasMore}
                className="rounded-md border border-[var(--nx-border)] px-3 py-2 text-sm font-medium text-[var(--nx-text)] disabled:opacity-50 hover:bg-[var(--nx-surface-raised)]"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </PartnerShell>
  );
}
