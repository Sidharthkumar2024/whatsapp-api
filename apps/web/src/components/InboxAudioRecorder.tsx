"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";

const RECORDING_FORMATS = [
  { mimeType: "audio/ogg;codecs=opus", fileType: "audio/ogg", extension: "ogg" },
  { mimeType: "audio/mp4;codecs=mp4a.40.2", fileType: "audio/mp4", extension: "m4a" },
  { mimeType: "audio/mp4", fileType: "audio/mp4", extension: "m4a" },
];

type Phase = "idle" | "requesting" | "recording" | "preparing" | "preview";
type Capture = { recorder?: MediaRecorder; stream?: MediaStream; timeout?: number };
type Preview = { file: File; url: string };

function releaseCapture(capture: Capture | null) {
  if (!capture) return;
  window.clearTimeout(capture.timeout);
  if (capture.recorder?.state === "recording") capture.recorder.stop();
  capture.stream?.getTracks().forEach((track) => track.stop());
}

export function InboxAudioRecorder({
  buttonClassName,
  disabled,
  onSend,
  onPendingChange,
}: {
  buttonClassName: string;
  disabled: boolean;
  onSend: (file: File) => Promise<boolean>;
  onPendingChange?: (pending: boolean) => void;
}) {
  const active = useRef<Capture | null>(null);
  const privatePreview = useRef<Preview | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    onPendingChange?.(phase !== "idle");
    return () => onPendingChange?.(false);
  }, [phase, onPendingChange]);

  useEffect(() => () => {
    const capture = active.current;
    active.current = null;
    releaseCapture(capture);
    if (privatePreview.current) URL.revokeObjectURL(privatePreview.current.url);
    privatePreview.current = null;
  }, []);

  function discard() {
    const capture = active.current;
    active.current = null;
    releaseCapture(capture);
    if (privatePreview.current) URL.revokeObjectURL(privatePreview.current.url);
    privatePreview.current = null;
    setPreviewUrl(null);
    setError("");
    setPhase("idle");
  }

  async function start() {
    if (disabled || active.current || privatePreview.current) return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Microphone access is unavailable here. Open the Inbox over HTTPS or attach an audio file.");
      return;
    }
    const format = RECORDING_FORMATS.find(({ mimeType }) => MediaRecorder.isTypeSupported(mimeType));
    if (!format) {
      setError("This browser can’t record a WhatsApp audio format. Attach an audio file instead.");
      return;
    }

    const capture: Capture = {};
    active.current = capture;
    setPhase("requesting");
    try {
      capture.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (active.current !== capture) {
        releaseCapture(capture);
        return;
      }

      const recorder = new MediaRecorder(capture.stream, { mimeType: format.mimeType, audioBitsPerSecond: 128_000 });
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onstop = () => {
        if (active.current !== capture) return;
        active.current = null;
        releaseCapture(capture);
        const file = new File(chunks, `recording.${format.extension}`, { type: format.fileType });
        if (!file.size) {
          setPhase("idle");
          setError("No audio was captured. Try recording again.");
          return;
        }
        const url = URL.createObjectURL(file);
        privatePreview.current = { file, url };
        setPreviewUrl(url);
        setPhase("preview");
      };
      recorder.onerror = () => {
        if (active.current !== capture) return;
        discard();
        setError("The recording failed. Try again or attach an audio file.");
      };
      recorder.start();
      setPhase("recording");
      capture.timeout = window.setTimeout(() => {
        if (recorder.state === "recording") {
          setPhase("preparing");
          recorder.stop();
        }
      }, 5 * 60_000);
    } catch (cause) {
      if (active.current !== capture) return;
      discard();
      setError(cause instanceof DOMException && cause.name === "NotAllowedError"
        ? "Allow microphone access for this site to record audio."
        : "Could not start the microphone. Check your input device or attach an audio file.");
    }
  }

  function stop() {
    const recorder = active.current?.recorder;
    if (recorder?.state !== "recording") return;
    setPhase("preparing");
    recorder.stop();
  }

  async function send() {
    const preview = privatePreview.current;
    if (!preview || disabled || sending) return;
    setSending(true);
    const sent = await onSend(preview.file);
    if (privatePreview.current !== preview) return;
    setSending(false);
    if (sent) discard();
  }

  const recording = phase === "recording";
  return (
    <>
      <button
        type="button"
        aria-label={recording ? "Stop recording" : "Record audio"}
        title={recording ? "Stop recording" : "Record audio"}
        className={buttonClassName}
        disabled={recording ? false : disabled || phase !== "idle"}
        onClick={recording ? stop : () => void start()}
      >
        {recording ? <Square aria-hidden="true" className="size-3.5 fill-current text-red-600 dark:text-red-300" /> : <Mic aria-hidden="true" className="size-4" />}
      </button>
      {(phase !== "idle" || error) && (
        <div className="order-last flex w-full flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs dark:border-slate-600">
          {error ? <p role="alert" className="m-0 flex-1 text-red-700 dark:text-red-300">{error}</p> : previewUrl ? (
            <audio aria-label="Audio recording preview" controls preload="metadata" src={previewUrl} className="h-9 min-w-0 max-w-full flex-1 basis-36" />
          ) : (
            <p role="status" className="m-0 flex-1">
              {recording ? "Recording audio…" : phase === "requesting" ? "Waiting for microphone access…" : "Preparing recording…"}
            </p>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button type="button" className="nx-workspace-button text-xs" onClick={discard} disabled={sending}>
              {phase === "idle" ? "Dismiss" : "Discard"}
            </button>
            {previewUrl && (
              <button type="button" className="nx-workspace-button nx-workspace-button-primary text-xs" onClick={() => void send()} disabled={disabled || sending}>
                {sending ? "Sending audio…" : "Send audio"}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
