import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, X } from "lucide-react";
import Link from "next/link";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, type BrowserSessionSnapshot } from "../../src/lib/api";
import { encodeVoiceClip, RECORDING_SECONDS, startVoiceCapture } from "./voice-audio";
import type { VoiceModelOption } from "./model-picker";

type Language = "hi-IN" | "en-IN";
type Phase = "idle" | "microphone" | "recording" | "preparing" | "sending";
type Readiness = {
  ready: boolean;
  reason?: string;
  reasoningProviders: VoiceModelOption[];
};
type VoiceReply = { transcript: string; reply: string; audioBase64: string; audioMimeType: "audio/wav" };
type Operation = { controller: AbortController; capture: boolean; stop?: () => void };

const progress: Record<Phase, string> = {
  idle: "",
  microphone: "Waiting for microphone permission…",
  recording: `Recording. The microphone stops after ${RECORDING_SECONDS} seconds.`,
  preparing: "Preparing your clip…",
  sending: "Generating a voice reply…",
};

export function VoicePreview({ assistantId, name, preferredModel, session, onClose }: {
  assistantId: string;
  name: string;
  preferredModel: string;
  session: BrowserSessionSnapshot;
  onClose: () => void;
}) {
  const path = `/api/v1/call-assistants/${encodeURIComponent(assistantId)}/voice-preview`;
  const heading = useRef<HTMLHeadingElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const responseUrl = useRef<string | null>(null);
  const currentOperation = useRef<Operation | null>(null);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [readinessError, setReadinessError] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const [language, setLanguage] = useState<Language>("en-IN");
  const [provider, setProvider] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [clip, setClip] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ transcript: string; reply: string; url: string } | null>(null);

  const releaseAudio = useCallback(() => {
    if (!responseUrl.current) return;
    audio.current?.pause();
    URL.revokeObjectURL(responseUrl.current);
    responseUrl.current = null;
  }, []);

  const releaseOperation = useCallback(() => {
    currentOperation.current?.controller.abort();
    currentOperation.current = null;
  }, []);

  const discard = useCallback(() => {
    releaseOperation();
    releaseAudio();
    setClip(null);
    setResult(null);
    setPhase("idle");
    setError(null);
  }, [releaseOperation, releaseAudio]);

  useEffect(() => {
    heading.current?.focus();
    const controller = new AbortController();

    function accountChanged() {
      if (browserSessionIsCurrent(session)) return;
      controller.abort();
      discard();
      setDisconnected(true);
    }
    function onVisibilityChange() {
      if (document.hidden && currentOperation.current?.capture) discard();
    }
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, accountChanged);
    window.addEventListener("storage", accountChanged);
    window.addEventListener("pagehide", discard);
    document.addEventListener("visibilitychange", onVisibilityChange);

    if (browserSessionIsCurrent(session)) {
      void api.get<Readiness>(path, { cache: "no-store", signal: controller.signal }).then((data) => {
        if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
        setReadiness(data);
        const preferred = data.reasoningProviders.find(({ model }) => model === preferredModel);
        setProvider((preferred ?? data.reasoningProviders[0])?.id ?? "");
      }).catch(() => {
        if (!controller.signal.aborted && browserSessionIsCurrent(session)) setReadinessError(true);
      });
    } else {
      accountChanged();
    }

    return () => {
      controller.abort();
      releaseOperation();
      releaseAudio();
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, accountChanged);
      window.removeEventListener("storage", accountChanged);
      window.removeEventListener("pagehide", discard);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [discard, path, preferredModel, releaseAudio, releaseOperation, session]);

  function isCurrent(operation: Operation) {
    return currentOperation.current === operation && browserSessionIsCurrent(session);
  }

  function finish(operation: Operation) {
    if (!isCurrent(operation)) return;
    currentOperation.current = null;
    setPhase("idle");
  }

  async function record() {
    if (currentOperation.current || !readiness?.ready || !provider || !browserSessionIsCurrent(session)) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined" || typeof OfflineAudioContext === "undefined") {
      setError("This browser cannot record a preview. Open Nexa Flow over HTTPS in a browser with microphone access.");
      return;
    }

    discard();
    const operation: Operation = { controller: new AbortController(), capture: true };
    currentOperation.current = operation;
    setPhase("microphone");

    async function prepare(recording: Blob) {
      if (!isCurrent(operation)) return;
      setPhase("preparing");
      try {
        const audioBase64 = await encodeVoiceClip(recording);
        if (isCurrent(operation)) setClip(audioBase64);
      } catch {
        if (isCurrent(operation)) setError("The recording could not be prepared. Record a new clip and try again.");
      } finally {
        finish(operation);
      }
    }

    try {
      const stop = await startVoiceCapture(operation.controller.signal, prepare, () => {
        if (!isCurrent(operation)) return;
        setError("The microphone stopped recording. Please try again.");
        finish(operation);
      });
      if (!stop || !isCurrent(operation)) {
        operation.controller.abort();
        return;
      }
      operation.stop = stop;
      setPhase("recording");
    } catch (failure) {
      if (!isCurrent(operation)) return;
      const permissionDenied = failure instanceof Error && failure.name === "NotAllowedError";
      setError(permissionDenied
        ? "Microphone access is blocked. Allow access in your browser and try again."
        : "The microphone could not start. Check that a microphone is available and try again.");
      finish(operation);
    }
  }

  function stopRecording() {
    const operation = currentOperation.current;
    if (!operation?.stop || !isCurrent(operation)) return;
    setPhase("preparing");
    operation.stop();
  }

  async function send() {
    if (!clip || !provider || currentOperation.current || !browserSessionIsCurrent(session)) return;
    const operation: Operation = { controller: new AbortController(), capture: false };
    currentOperation.current = operation;
    setPhase("sending");
    setError(null);
    try {
      const response = await api.post<VoiceReply>(path, {
        audioBase64: clip,
        reasoningProviderId: provider,
        language,
      }, { cache: "no-store", signal: operation.controller.signal });
      if (!isCurrent(operation)) return;
      if (response.audioMimeType !== "audio/wav" || !response.audioBase64) throw new Error("Unexpected voice format.");
      const bytes = Uint8Array.from(atob(response.audioBase64), (byte) => byte.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: response.audioMimeType }));
      responseUrl.current = url;
      setResult({ transcript: response.transcript, reply: response.reply, url });
      setClip(null);
    } catch (failure) {
      if (isCurrent(operation)) {
        setError(failure instanceof ApiClientError ? failure.message : "Unable to get a voice reply. Please try again.");
      }
    } finally {
      finish(operation);
    }
  }

  const ready = !disconnected && readiness?.ready && readiness.reasoningProviders.length > 0;

  return (
    <section id="assistant-voice-preview" aria-labelledby="voice-preview-heading" className="mb-6 space-y-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 tabIndex={-1} ref={heading} id="voice-preview-heading" className="flex items-center gap-2 text-lg font-semibold">
            <Mic aria-hidden="true" className="size-5 shrink-0" /> Voice preview
          </h2>
          <p className="mt-1 break-words text-sm text-[var(--nx-muted)]">Try one reply from {name} in your browser.</p>
        </div>
        <button type="button" onClick={() => { discard(); onClose(); }} aria-label="Close voice preview" className="nx-workspace-button min-h-11 min-w-11">
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 basis-64 text-sm text-[var(--nx-muted)]">
          This test uses the assistant’s saved role and instructions with Sarvam’s standard voice.
        </p>
        <Link href="/learn/guide/ai-voice-preview" className="nx-workspace-button min-h-11 px-3">Voice preview guide</Link>
      </div>

      {!ready && (
        <p role="status" className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2 text-sm">
          {disconnected ? "The browser account changed. Reopen the page to start a new preview."
            : readinessError ? "Preview availability could not be checked. Close and reopen this preview to try again."
            : readiness ? readiness.reason ?? "Add a voice and AI provider in Integrations to use the preview."
            : "Checking voice preview availability…"}
        </p>
      )}

      {ready && (
        <>
          <p className="text-sm text-[var(--nx-muted)]">
            Record up to {RECORDING_SECONDS} seconds. When you send a clip, Sarvam processes the audio and the selected AI model receives its transcript.
          </p>
          <fieldset disabled={phase !== "idle"} className="grid min-w-0 gap-3 sm:grid-cols-2">
            <div className="min-w-0 text-sm font-medium">
              <label htmlFor="voice-preview-language">Language</label>
              <select id="voice-preview-language" value={language} onChange={(event) => setLanguage(event.target.value as Language)} className="nx-workspace-field mt-1 min-h-11 w-full rounded-lg px-3">
                <option value="en-IN">English (India)</option>
                <option value="hi-IN">Hindi</option>
              </select>
            </div>
            <div className="min-w-0 text-sm font-medium">
              <label htmlFor="voice-preview-model">AI model</label>
              <select id="voice-preview-model" value={provider} onChange={(event) => setProvider(event.target.value)} className="nx-workspace-field mt-1 min-h-11 w-full rounded-lg px-3">
                {readiness.reasoningProviders.map((option) => (
                  <option key={option.id} value={option.id}>{option.label} · {option.model}</option>
                ))}
              </select>
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-2">
            {phase === "recording" ? (
              <button type="button" onClick={stopRecording} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4">Stop recording</button>
            ) : phase === "idle" && (clip ? (
              <button type="button" onClick={() => void send()} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4">Send for preview</button>
            ) : (
              <button type="button" onClick={() => void record()} className="nx-workspace-button nx-workspace-button-primary min-h-11 gap-2 px-4">
                <Mic aria-hidden="true" className="size-4" /> Record voice
              </button>
            ))}
            {phase !== "sending" && (phase !== "idle" || clip) && (
              <button type="button" onClick={discard} className="nx-workspace-button min-h-11 px-4">Discard clip</button>
            )}
            <span role="status" className="text-sm text-[var(--nx-muted)]">{progress[phase] || (clip ? "Clip ready to send." : "")}</span>
          </div>
          {error && <p role="alert" className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2 text-sm">{error}</p>}

          {result && (
            <div className="space-y-3 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm" aria-live="polite">
              <div>
                <h3 className="font-semibold">Transcript</h3>
                <p className="mt-1 whitespace-pre-wrap break-words">{result.transcript}</p>
              </div>
              <div>
                <h3 className="font-semibold">Assistant reply</h3>
                <p className="mt-1 whitespace-pre-wrap break-words">{result.reply}</p>
              </div>
              {/* The generated voice has a text equivalent in the reply above. */}
              <audio ref={audio} aria-label="Play assistant reply" controls preload="none" src={result.url} className="block w-full max-w-md" />
            </div>
          )}
        </>
      )}
    </section>
  );
}
