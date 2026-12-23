import { useEffect, useState } from "react";
import Link from "next/link";
import { api, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, type BrowserSessionSnapshot } from "../../src/lib/api";

export type VoiceModelOption = { id: string; label: string; provider: string; model: string };

export function ModelPicker({ value, onChange, session, canManageProviders }: {
  value: string;
  onChange: (model: string) => void;
  session: BrowserSessionSnapshot;
  canManageProviders: boolean;
}) {
  const [models, setModels] = useState<VoiceModelOption[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error" | "disconnected">("loading");

  useEffect(() => {
    const controller = new AbortController();
    function accountChanged() {
      if (browserSessionIsCurrent(session)) return;
      controller.abort();
      setModels([]);
      setState("disconnected");
    }
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, accountChanged);
    window.addEventListener("storage", accountChanged);
    if (browserSessionIsCurrent(session)) {
      void api.get<VoiceModelOption[]>("/api/v1/call-assistants/voice-models", { cache: "no-store", signal: controller.signal }).then((options) => {
        if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
        const seen = new Set<string>();
        setModels(options.filter(({ model }) => {
          if (seen.has(model)) return false;
          seen.add(model);
          return true;
        }));
        setState("ready");
      }).catch(() => {
        if (!controller.signal.aborted && browserSessionIsCurrent(session)) setState("error");
      });
    } else {
      accountChanged();
    }
    return () => {
      controller.abort();
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, accountChanged);
      window.removeEventListener("storage", accountChanged);
    };
  }, [session]);

  const message = {
    loading: "Loading connected models…",
    ready: models.length ? "Choose a model from your workspace’s AI providers." : "Connect a supported text model to choose it here. You can save a draft now.",
    error: "Models couldn’t load. Reopen the form to retry or save a draft now.",
    disconnected: "The browser account changed. Reopen the page to create an assistant.",
  }[state];

  return (
    <div className="space-y-2">
      <label htmlFor="assistant-model" className="text-sm font-medium">AI model</label>
      <select id="assistant-model" value={value} onChange={(event) => onChange(event.target.value)}
        aria-describedby="assistant-model-help" disabled={state === "disconnected"}
        className="nx-workspace-field block min-h-11 w-full rounded-lg px-3 sm:max-w-sm">
        <option value="">Choose later</option>
        {models.map(({ id, label, model }) => <option key={id} value={model}>{label} · {model}</option>)}
      </select>
      <p id="assistant-model-help" role="status" className="text-xs text-[var(--nx-muted)]">{message}</p>
      {canManageProviders && <Link href="/ai-providers" className="nx-workspace-button min-h-10 px-3">Manage AI providers</Link>}
    </div>
  );
}
