"use client";

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { plainWords } from "../../../src/lib/utils";

interface AccountData {
  user: {
    id: string;
    email: string;
    name: string;
    createdAt: string;
  };
  account: {
    id: string;
    name: string;
    type: string;
    createdAt: string;
  };
}

function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function AccountPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const [data, setData] = useState<AccountData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  // Account info form
  const [accountName, setAccountName] = useState("");
  const [userName, setUserName] = useState("");
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountSaved, setAccountSaved] = useState(false);

  // Password form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);

  const loadData = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await api.get<AccountData>("/api/v1/partner/account");
      setData(response);
      setAccountName(response.account.name);
      setUserName(response.user.name);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not load account info.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    void loadData();
  }, [user]);

  const handleSaveAccount = async () => {
    if (!accountName.trim() || !userName.trim()) {
      setError("All fields are required.");
      return;
    }

    setSavingAccount(true);
    setError(null);
    try {
      const response = await api.put<AccountData>("/api/v1/partner/account", {
        name: accountName,
        userDisplayName: userName,
      });
      setData(response);
      setAccountSaved(true);
      setTimeout(() => setAccountSaved(false), 3000);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not update account.");
    } finally {
      setSavingAccount(false);
    }
  };

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError("All password fields are required.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }

    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }

    setSavingPassword(true);
    setError(null);
    try {
      await api.put("/api/v1/partner/account/password", {
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordSaved(true);
      setTimeout(() => setPasswordSaved(false), 3000);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not change password.");
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Account Settings</h1>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">
          Manage your account information and security settings.
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {busy && <p className="text-sm text-[var(--nx-muted)]">Loading account info…</p>}

      {!busy && data && (
        <div className="space-y-6">
          {/* Account Information */}
          <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold text-[var(--nx-text)]">Account Information</h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-[var(--nx-text)] mb-1">
                  Partner Account Name
                </label>
                <input
                  type="text"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  className="min-h-12 w-full rounded border border-[var(--nx-border)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <p className="mt-1 text-xs text-[var(--nx-muted)]">
                  Created {formatDate(data.account.createdAt)}
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--nx-text)] mb-1">
                  Your Name
                </label>
                <input
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  className="min-h-12 w-full rounded border border-[var(--nx-border)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--nx-text)] mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  value={data.user.email}
                  disabled
                  className="min-h-12 w-full rounded border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2 text-sm text-[var(--nx-muted)]"
                />
                <p className="mt-1 text-xs text-[var(--nx-muted)]">Email cannot be changed</p>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  onClick={handleSaveAccount}
                  disabled={savingAccount}
                  className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
                >
                  {savingAccount ? "Saving..." : "Save Changes"}
                </button>
                {accountSaved && (
                  <div className="flex items-center rounded-md bg-green-50 px-3 py-2 text-xs font-medium text-green-700 border border-green-200">
                    ✓ Saved
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Password Change */}
          <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold text-[var(--nx-text)]">Change Password</h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-[var(--nx-text)] mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter your current password"
                  className="min-h-12 w-full rounded border border-[var(--nx-border)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--nx-text)] mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="min-h-12 w-full rounded border border-[var(--nx-border)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--nx-text)] mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm your new password"
                  className="min-h-12 w-full rounded border border-[var(--nx-border)] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  onClick={handleChangePassword}
                  disabled={savingPassword}
                  className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
                >
                  {savingPassword ? "Changing..." : "Change Password"}
                </button>
                {passwordSaved && (
                  <div className="flex items-center rounded-md bg-green-50 px-3 py-2 text-xs font-medium text-green-700 border border-green-200">
                    ✓ Password changed
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Account Details */}
          <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold text-[var(--nx-text)]">Account Details</h2>

            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">Account Type:</span>
                <span className="font-medium text-[var(--nx-text)]">{data.account.type === "WHITE_LABEL" ? "White-label partner" : plainWords(data.account.type)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">Account Created:</span>
                <span className="font-medium text-[var(--nx-text)]">
                  {formatDate(data.account.createdAt)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--nx-muted)]">User Created:</span>
                <span className="font-medium text-[var(--nx-text)]">
                  {formatDate(data.user.createdAt)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </PartnerShell>
  );
}
