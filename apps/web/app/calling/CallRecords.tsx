import { ACTIVE_CALL_STATUSES, callDate, type CallRecord } from "./call-log-view";

export function CallRecords({ calls, emptyMessage, cancellingCall, onCancel }: {
  calls: CallRecord[];
  emptyMessage: string;
  cancellingCall: string | null;
  onCancel: (id: string) => void;
}) {
  return <div className="overflow-x-auto">
    <table className="w-full min-w-[760px] text-left text-sm">
      <caption className="sr-only">Recorded call status, parties, provider and summaries</caption>
      <thead className="border-b border-[var(--nx-border)] text-xs uppercase tracking-wide text-[var(--nx-muted)]">
        <tr>{["When", "Direction / provider", "Parties", "Duration", "Status", "Details / control"].map(label => <th key={label} scope="col" className="px-3 py-3 font-semibold">{label}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-[var(--nx-border)]">
        {calls.length === 0 ? <tr><td colSpan={6} className="px-3 py-8 text-center text-[var(--nx-muted)]">{emptyMessage}</td></tr> : calls.map(call => {
          const date = callDate(call);
          const active = ACTIVE_CALL_STATUSES.has(call.status);
          return <tr key={call.id}>
            <td className="px-3 py-3 text-[var(--nx-muted)]">{date ? <time dateTime={date.toISOString()}>{date.toLocaleString()}</time> : "Not recorded"}</td>
            <td className="px-3 py-3"><span className="block">{call.direction === "INBOUND" ? "Inbound" : "Outbound"}</span><span className="text-xs text-[var(--nx-muted)]">{call.provider ?? "Manual log"}</span></td>
            <td className="px-3 py-3 font-mono text-xs"><span className="block">{call.fromNumber}</span><span className="text-[var(--nx-muted)]">to {call.toNumber}</span></td>
            <td className="px-3 py-3">{call.durationLabel}</td>
            <td className="px-3 py-3"><span className={`inline-flex rounded-full border px-2 py-1 text-xs ${call.status === "FAILED" ? "nx-status-danger" : call.status === "COMPLETED" ? "nx-status-success" : active ? "nx-status-info" : ["MISSED", "NO_ANSWER", "BUSY"].includes(call.status) ? "nx-status-warning" : "nx-status-neutral"}`}>{call.status.replaceAll("_", " ")}</span></td>
            <td className="min-w-52 px-3 py-3">
              {call.provider === "TWILIO" && active && call.providerCallId && <button type="button" onClick={() => onCancel(call.id)} disabled={cancellingCall !== null} className="nx-workspace-button nx-button-danger mb-2 min-h-9 text-xs" aria-label={`Cancel call to ${call.toNumber}`}>{cancellingCall === call.id ? "Cancelling…" : "Cancel call"}</button>}
              <details className="text-xs">
                <summary className="cursor-pointer rounded px-1 py-1 underline-offset-2 hover:underline">View recorded details</summary>
                <dl className="mt-2 max-w-sm space-y-2 break-words text-[var(--nx-muted)]">
                  <div><dt className="font-medium">Provider call ID</dt><dd className="break-all">{call.providerCallId ?? "Not recorded"}</dd></div>
                  <div><dt className="font-medium">Recorded summary</dt><dd>{call.aiSummary || "No summary recorded."}</dd></div>
                  <div><dt className="font-medium">Transcript</dt><dd className="whitespace-pre-wrap">{call.transcript || "No transcript recorded."}</dd></div>
                </dl>
              </details>
            </td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}
