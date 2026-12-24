"use client";

import { useEffect, useState, type FormEvent } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface ProfileFields {
  firstName: string;
  lastName: string;
  mobileNumber: string;
  whatsappNumber: string;
  contactEmail: string;
  gstin: string;
  signInEmail: string;
  canManageBilling: boolean;
}

const profilePath = "/api/v1/customer/account-profile";
const fieldClass = "nx-workspace-field block min-h-12 w-full text-base";

export default function DashboardSettingsPage() {
  const { user, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [profile, setProfile] = useState<ProfileFields | null>(null);
  const [savedGstin, setSavedGstin] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [reload, setReload] = useState(0);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    api.get<ProfileFields>(profilePath, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        setProfile(result);
        setSavedGstin(result.gstin);
      })
      .catch(failure => {
        if (!controller.signal.aborted) setError(failure instanceof ApiClientError ? failure.message : "Could not load your profile.");
      });
    return () => controller.abort();
  }, [reload, userId]);

  function edit(field: keyof ProfileFields, value: string) {
    setSaved(false);
    setProfile(current => current ? { ...current, [field]: value } : current);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || saving) return;
    const { firstName, lastName, mobileNumber, whatsappNumber, contactEmail, gstin, canManageBilling } = profile;
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const result = await api.put<ProfileFields>(profilePath, {
        firstName, lastName, mobileNumber, whatsappNumber, contactEmail,
        ...(canManageBilling && gstin !== savedGstin ? { gstin } : {}),
      });
      setProfile(result);
      setSavedGstin(result.gstin);
      setSaved(true);
    } catch (failure) {
      setError(failure instanceof ApiClientError ? failure.message : "Could not save your profile.");
    } finally { setSaving(false); }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      <div className="w-full min-w-0 space-y-5">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Account &amp; profile</h1>
        {error && <p role="alert" className="rounded-xl border border-red-300 p-4 text-sm text-red-800 dark:border-red-800 dark:text-red-300">{error}</p>}
        {saved && <p role="status" className="rounded-xl border border-emerald-300 p-4 text-sm text-emerald-800 dark:border-emerald-800 dark:text-emerald-300">Profile saved.</p>}
        {!profile ? (
          error ? <button type="button" className="nx-workspace-button min-h-10" onClick={() => { setError(""); setReload(count => count + 1); }}>Retry loading profile</button>
            : <p role="status" className="text-sm text-[var(--nx-muted)]">Loading profile…</p>
        ) : (
          <form onSubmit={save} className="space-y-5">
            <fieldset disabled={saving} className="nx-surface grid min-w-0 gap-5 p-5 sm:grid-cols-2 sm:p-7">
              <h2 className="text-lg font-semibold sm:col-span-2">Profile details</h2>
              <label className="grid gap-2 text-sm font-medium">First name
                <input required maxLength={80} autoComplete="given-name" className={fieldClass} value={profile.firstName} onChange={event => edit("firstName", event.target.value)} />
              </label>
              <label className="grid gap-2 text-sm font-medium">Last name
                <input maxLength={80} autoComplete="family-name" className={fieldClass} value={profile.lastName} onChange={event => edit("lastName", event.target.value)} />
              </label>
              <label className="grid gap-2 text-sm font-medium">Mobile number
                <input type="tel" maxLength={32} autoComplete="tel" placeholder="+91 98765 43210" className={fieldClass} value={profile.mobileNumber} onChange={event => edit("mobileNumber", event.target.value)} />
              </label>
              <label className="grid gap-2 text-sm font-medium">WhatsApp number
                <input type="tel" maxLength={32} placeholder="+91 98765 43210" className={fieldClass} value={profile.whatsappNumber} onChange={event => edit("whatsappNumber", event.target.value)} />
              </label>
              <label className="grid gap-2 text-sm font-medium">Sign-in email
                <input readOnly type="email" className={`${fieldClass} bg-[var(--nx-surface-raised)]`} value={profile.signInEmail} />
              </label>
              <label className="grid gap-2 text-sm font-medium">Contact email <span className="sr-only">(optional)</span>
                <input type="email" maxLength={254} placeholder={profile.signInEmail} className={fieldClass} value={profile.contactEmail} onChange={event => edit("contactEmail", event.target.value)} />
              </label>
            </fieldset>
            {profile.canManageBilling && (
              <section aria-labelledby="invoice-details" className="nx-surface space-y-3 p-5 sm:p-7">
                <h2 id="invoice-details" className="text-lg font-semibold">Invoice details</h2>
                <p className="text-sm text-[var(--nx-muted)]">Add a GSTIN to include it on future invoices for this workspace.</p>
                <label className="grid max-w-md gap-2 text-sm font-medium">GST number (optional)
                  <input disabled={saving} maxLength={15} autoCapitalize="characters" spellCheck={false} className={`${fieldClass} uppercase`} value={profile.gstin} onChange={event => edit("gstin", event.target.value)} />
                </label>
              </section>
            )}
            <button type="submit" disabled={saving} className="nx-workspace-button nx-workspace-button-primary min-h-10">{saving ? "Saving…" : "Save changes"}</button>
          </form>
        )}
      </div>
    </DashboardShell>
  );
}
