"use client";

import { useEffect, useState } from "react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { Copy, Trash2, Plus } from "lucide-react";

interface ApiKey {
  id: string;
  name: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  rateLimit: number;
}

interface CreateResponse {
  id: string;
  name: string;
  key: string;
  prefix: string;
  createdAt: string;
}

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

export default function PartnerApiKeysPage() {
  const { user, loading, signOut } = useAuth({ required: true });
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createdKey, setCreatedKey] = useState<CreateResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const loadKeys = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await api.get<ApiKey[]>("/api/v1/partner/api-keys");
      setKeys(data);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not load API keys.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    void loadKeys();
  }, [user]);

  const handleCreate = async () => {
    if (!newKeyName.trim()) {
      setError("Key name is required.");
      return;
    }

    setCreating(true);
    setError(null);
    try {
      const data = await api.post<CreateResponse>("/api/v1/partner/api-keys", {
        name: newKeyName,
        rateLimit: 1000,
      });
      setCreatedKey(data);
      setNewKeyName("");
      setShowCreate(false);
      await loadKeys();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not create API key.");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (keyId: string) => {
    if (!confirm("Are you sure you want to revoke this API key?")) return;

    setError(null);
    try {
      await api.delete(`/api/v1/partner/api-keys/${keyId}`);
      setKeys(keys.filter((k) => k.id !== keyId));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not revoke API key.");
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">API Keys</h1>
        <p className="mt-1 text-sm text-slate-500">
          Generate and manage API keys for programmatic access to the Partner API.
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {createdKey && (
        <div className="mb-4 rounded-md border border-green-200 bg-green-50 px-4 py-3">
          <p className="text-sm font-semibold text-green-800 mb-2">API Key Created</p>
          <p className="text-xs text-green-700 mb-3">
            Save this key somewhere safe. You won't be able to see it again.
          </p>
          <div className="flex items-center gap-2 mb-3">
            <code className="flex-1 rounded bg-white px-2 py-1 font-mono text-xs text-slate-900 border border-green-200">
              {createdKey.key}
            </code>
            <button
              onClick={() => copyToClipboard(createdKey.key)}
              className="rounded border border-green-600 bg-green-600 text-white px-2 py-1 text-xs hover:bg-green-700 flex items-center gap-1"
            >
              <Copy className="h-3 w-3" />
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <button
            onClick={() => setCreatedKey(null)}
            className="text-xs text-green-700 hover:text-green-800 font-medium"
          >
            Dismiss
          </button>
        </div>
      )}

      {!showCreate && (
        <div className="mb-6 flex justify-end">
          <button
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New API Key
          </button>
        </div>
      )}

      {showCreate && (
        <div className="mb-6 rounded-md border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="mb-3 font-medium text-slate-900">Create New API Key</h3>
          <div className="space-y-3">
            <input
              type="text"
              placeholder="Key name (e.g., Production)"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="flex gap-2">
              <button
                onClick={handleCreate}
                disabled={creating}
                className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {creating ? "Creating..." : "Create"}
              </button>
              <button
                onClick={() => setShowCreate(false)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {busy && <p className="text-sm text-slate-500">Loading API keys…</p>}

      {!busy && keys.length === 0 && (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-6 text-center">
          <p className="text-sm text-slate-600">No API keys yet.</p>
        </div>
      )}

      {!busy && keys.length > 0 && (
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="px-4 py-3 text-left font-semibold text-slate-700">Name</th>
                <th className="px-4 py-3 text-left font-semibold text-slate-700">Created</th>
                <th className="px-4 py-3 text-left font-semibold text-slate-700">Last Used</th>
                <th className="px-4 py-3 text-left font-semibold text-slate-700">Expires</th>
                <th className="px-4 py-3 text-left font-semibold text-slate-700">Rate Limit</th>
                <th className="px-4 py-3 text-right font-semibold text-slate-700">Actions</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((key) => (
                <tr key={key.id} className="border-b border-slate-200 hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-900">{key.name}</td>
                  <td className="px-4 py-3 text-slate-600">{formatDate(key.createdAt)}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {key.lastUsedAt ? formatDate(key.lastUsedAt) : "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {key.expiresAt ? formatDate(key.expiresAt) : "—"}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{key.rateLimit}/min</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => handleRevoke(key.id)}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                      title="Revoke this API key"
                    >
                      <Trash2 className="h-3 w-3" />
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PartnerShell>
  );
}
