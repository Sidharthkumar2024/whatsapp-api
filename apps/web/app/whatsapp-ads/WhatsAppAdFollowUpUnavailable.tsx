"use client";

export function WhatsAppAdFollowUpUnavailable() {
  return <section aria-label="Ad lead follow-up availability" className="nx-surface space-y-3 p-5">
    <h2 className="text-lg font-semibold">Lead follow-up is not enabled here</h2>
    <p className="text-sm text-[var(--nx-muted)]">Saving an ad setup does not start a follow-up sequence. This workspace does not yet have the dedicated per-number ad-lead follow-up controls on this screen.</p>
    <p className="text-sm text-[var(--nx-muted)]">Existing chatbots and reminders keep their own settings. Review those separately before turning on any automatic messages.</p>
  </section>;
}
