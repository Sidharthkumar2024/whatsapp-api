"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../lib/api";

export type CommentContinuationType = "NONE" | "AI_AGENT" | "VISUAL_FLOW";
export interface CommentNativeValue {
  continuationType: CommentContinuationType;
  continuationTargetId: string;
  autoHide: boolean;
  autoLike: boolean;
}
interface Capability { platform: "INSTAGRAM" | "FACEBOOK"; available: boolean; autoHide: boolean; autoLike: boolean; note: string }
interface Capabilities { platforms: Capability[]; continuation: { types: CommentContinuationType[] } }
interface Target { id: string; name: string; channel: "INSTAGRAM" | "FACEBOOK"; accountId: string }
const field = "nx-workspace-field nx-workspace-select mt-2 block min-h-11 min-w-0 w-full rounded-lg px-3 py-2 text-sm";
const button = "nx-workspace-button min-h-10 px-3 py-2 text-sm";

function capabilityResponse(value: unknown): value is Capabilities {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<Capabilities>;
  return Array.isArray(data.platforms) && data.platforms.length === 2 && new Set(data.platforms.map(row => row.platform)).size === 2 &&
    data.platforms.every(row => row && ["INSTAGRAM", "FACEBOOK"].includes(row.platform) && [row.available, row.autoHide, row.autoLike].every(flag => typeof flag === "boolean")) &&
    Array.isArray(data.continuation?.types) && data.continuation.types.every(type => ["NONE", "AI_AGENT", "VISUAL_FLOW"].includes(type));
}
function targetResponse(value: unknown): value is { targets: Target[] } {
  if (!value || typeof value !== "object" || !Array.isArray((value as { targets?: unknown }).targets)) return false;
  return (value as { targets: Target[] }).targets.every(row => row && typeof row.id === "string" && row.id.length > 0 && typeof row.name === "string" && row.name.length > 0 &&
    ["INSTAGRAM", "FACEBOOK"].includes(row.channel) && typeof row.accountId === "string");
}

export function CommentNativeOptions({ platform, delivery, value, originalType, onChange, onValidationChange, disabled, canManageAi, canPublishFlows, aiEnabled, flowsEnabled, whatsAppLink, instagramConnected }: {
  platform: string;
  delivery: string;
  value: CommentNativeValue;
  originalType: CommentContinuationType;
  onChange: (value: CommentNativeValue) => void;
  onValidationChange: (message: string | null) => void;
  disabled: boolean;
  canManageAi: boolean;
  canPublishFlows: boolean;
  aiEnabled: boolean;
  flowsEnabled: boolean;
  whatsAppLink: boolean;
  instagramConnected: boolean | null;
}) {
  const [session] = useState(captureBrowserSession);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [capLoading, setCapLoading] = useState(true);
  const [capError, setCapError] = useState<string | null>(null);
  const [capRevision, setCapRevision] = useState(0);
  const [targets, setTargets] = useState<Target[]>([]);
  const [targetLoading, setTargetLoading] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const [targetRevision, setTargetRevision] = useState(0);
  const requestVersion = useRef(0);
  const missingOriginalPermission = originalType === "AI_AGENT" && !canManageAi || originalType === "VISUAL_FLOW" && !canPublishFlows;
  const targetPermission = value.continuationType === "AI_AGENT" ? canManageAi && aiEnabled : canPublishFlows && flowsEnabled;
  const canLoadTargets = value.continuationType !== "NONE" && delivery === "DM" && targetPermission && Boolean(capabilities?.continuation.types.includes(value.continuationType));

  useEffect(() => {
    const controller = new AbortController();
    setCapLoading(true); setCapError(null); setCapabilities(null);
    api.get<unknown>("/api/v1/instagram/rules/capabilities", { signal: controller.signal }).then(data => {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      if (!capabilityResponse(data)) throw new Error("Supported comment options could not be loaded.");
      setCapabilities(data);
    }).catch(error => {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setCapError(error instanceof ApiClientError ? error.message : "Supported comment options could not be loaded.");
    }).finally(() => { if (!controller.signal.aborted && browserSessionIsCurrent(session)) setCapLoading(false); });
    return () => controller.abort();
  }, [session, capRevision]);

  useEffect(() => {
    const version = ++requestVersion.current;
    const controller = new AbortController();
    setTargets([]); setTargetError(null); setTargetLoading(canLoadTargets);
    if (!canLoadTargets) return () => controller.abort();
    api.get<unknown>(`/api/v1/instagram/rules/continuation-targets?type=${value.continuationType}`, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted || version !== requestVersion.current || !browserSessionIsCurrent(session)) return;
      if (!targetResponse(data)) throw new Error("Native chatbots could not be loaded.");
      setTargets(data.targets);
    }).catch(error => {
      if (controller.signal.aborted || version !== requestVersion.current || !browserSessionIsCurrent(session)) return;
      setTargetError(error instanceof ApiClientError ? error.message : "Native chatbots could not be loaded.");
    }).finally(() => { if (!controller.signal.aborted && version === requestVersion.current && browserSessionIsCurrent(session)) setTargetLoading(false); });
    return () => controller.abort();
  }, [canLoadTargets, value.continuationType, platform, session, targetRevision]);

  const choices = useMemo(() => {
    const grouped = new Map<string, { id: string; name: string; channels: Set<string> }>();
    for (const target of targets) {
      if (platform !== "ALL" && target.channel !== platform) continue;
      const row = grouped.get(target.id) ?? { id: target.id, name: target.name, channels: new Set<string>() };
      row.channels.add(target.channel === "FACEBOOK" ? "Facebook Page" : "Instagram");
      grouped.set(target.id, row);
    }
    return [...grouped.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [targets, platform]);
  const scopes = platform === "ALL" ? ["INSTAGRAM", "FACEBOOK"] : [platform];
  const hideSupported = Boolean(capabilities && scopes.every(scope => capabilities.platforms.some(row => row.platform === scope && row.available && row.autoHide)));
  const likeSupported = Boolean(platform === "FACEBOOK" && capabilities?.platforms.some(row => row.platform === "FACEBOOK" && row.available && row.autoLike));
  const selectedMissing = Boolean(value.continuationTargetId && !choices.some(row => row.id === value.continuationTargetId));
  let validation: string | null = null;
  if (missingOriginalPermission) validation = "You need chatbot management permission to change this saved rule. Ask a workspace administrator.";
  else if (value.autoLike && platform !== "FACEBOOK") validation = "Auto-like applies only to Facebook Page comments. Remove it or choose Facebook Page.";
  else if ((value.autoHide || value.autoLike || value.continuationType !== "NONE") && (capLoading || capError)) validation = capLoading ? "Wait for supported comment options to load before saving." : "Reload supported comment options before saving this selection.";
  else if (value.autoHide && !hideSupported) validation = "Auto-hide is unavailable for the selected channels. Remove it before saving.";
  else if (value.autoLike && !likeSupported) validation = "Facebook auto-like is unavailable. Remove it before saving.";
  else if (value.continuationType !== "NONE") {
    if (delivery !== "DM") validation = "Native chatbot continuation requires a private DM. Choose Private DM or remove the native continuation.";
    else if (whatsAppLink) validation = "Choose a native chatbot or a WhatsApp link for this rule.";
    else if (!targetPermission) validation = "This chatbot type is unavailable or needs additional management permission.";
    else if (targetLoading) validation = "Wait for native chatbots to load before saving.";
    else if (targetError) validation = "Reload native chatbots before saving this selection.";
    else if (!value.continuationTargetId || selectedMissing) validation = "Choose an available chatbot enabled on a connected account covered by this rule.";
  }
  useEffect(() => { onValidationChange(validation); }, [onValidationChange, validation]);
  const locked = disabled || missingOriginalPermission;

  return <>
    <fieldset className="min-w-0 space-y-3 rounded-lg border border-[var(--nx-border)] p-3 sm:col-span-2" aria-describedby="comment-actions-help" disabled={locked}>
      <legend className="px-1 text-sm font-medium text-[var(--nx-text)]">Comment actions</legend>
      <p id="comment-actions-help" className="text-xs text-[var(--nx-muted)]">Optional actions use the connected account&apos;s permissions. Each action has its own recorded result.</p>
      {capLoading && <p role="status" className="text-xs text-[var(--nx-muted)]">Loading supported actions…</p>}
      {capError && <div className="space-y-2"><p role="status" className="text-xs text-[var(--nx-muted)]">{capError} The standard reply can still be saved.</p><button type="button" className={button} onClick={() => setCapRevision(current => current + 1)}>Reload supported actions</button></div>}
      {(hideSupported || value.autoHide) && <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--nx-text)]">
        <input type="checkbox" checked={value.autoHide} disabled={!hideSupported && !value.autoHide} onChange={event => onChange({ ...value, autoHide: event.target.checked })} /> Auto-hide comment
      </label>}
      {(likeSupported || value.autoLike && platform === "FACEBOOK") && <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--nx-text)]">
        <input type="checkbox" checked={value.autoLike} disabled={!likeSupported && !value.autoLike} onChange={event => onChange({ ...value, autoLike: event.target.checked })} /> Auto-like Facebook comment
      </label>}
      {(platform === "INSTAGRAM" || platform === "ALL") && capabilities && <p className="text-xs text-[var(--nx-muted)]">Instagram hide applies to non-Live media. Instagram auto-like is not available.</p>}
      {value.autoLike && platform !== "FACEBOOK" && <div className="nx-status-danger space-y-2 rounded-lg border p-3 text-xs"><p>The saved Facebook auto-like selection does not apply to {platform === "ALL" ? "both platforms" : "Instagram"}.</p><button type="button" className={button} onClick={() => onChange({ ...value, autoLike: false })}>Remove unsupported auto-like</button></div>}
      {!capLoading && !capError && !hideSupported && !likeSupported && <p role="status" className="text-xs text-[var(--nx-muted)]">Comment actions are unavailable for the selected channels.</p>}
      {(platform === "INSTAGRAM" || platform === "ALL") && instagramConnected === false && <p className="nx-status-danger rounded-lg border p-3 text-xs">Instagram is not connected. Connect the account before expecting this rule to run.</p>}
    </fieldset>

    <fieldset className="min-w-0 space-y-3 rounded-lg border border-[var(--nx-border)] p-3 sm:col-span-2" aria-describedby="native-comment-help" disabled={locked}>
      <legend className="px-1 text-sm font-medium text-[var(--nx-text)]">Native chatbot continuation</legend>
      <p id="native-comment-help" className="text-xs text-[var(--nx-muted)]">Send the configured private reply first. The chatbot starts only after the customer replies to that DM, on the same Instagram or Facebook account.</p>
      {missingOriginalPermission && <p role="status" className="nx-status-danger rounded-lg border p-3 text-xs">{validation}</p>}
      <label className="block text-sm font-medium text-[var(--nx-text)]">Native continuation
        <select className={field} value={value.continuationType} onChange={event => onChange({ ...value, continuationType: event.target.value as CommentContinuationType, continuationTargetId: "" })}>
          <option value="NONE">Private reply only</option>
          <option value="AI_AGENT" disabled={delivery !== "DM" || whatsAppLink || !canManageAi || !aiEnabled || !capabilities?.continuation.types.includes("AI_AGENT")}>AI bot</option>
          <option value="VISUAL_FLOW" disabled={delivery !== "DM" || whatsAppLink || !canPublishFlows || !flowsEnabled || !capabilities?.continuation.types.includes("VISUAL_FLOW")}>Visual chatbot</option>
        </select>
      </label>
      {delivery !== "DM" && <p className="text-xs text-[var(--nx-muted)]">Choose Private DM to use a native chatbot.</p>}
      {whatsAppLink && <p className="text-xs text-[var(--nx-muted)]">Remove the WhatsApp link before choosing a native chatbot.</p>}
      {(!canManageAi || !canPublishFlows) && <p className="text-xs text-[var(--nx-muted)]">AI bots require AI agent management permission; visual chatbots require flow publishing permission.</p>}
      {value.continuationType !== "NONE" && <>
        <label className="block text-sm font-medium text-[var(--nx-text)]">Native chatbot
          <select className={field} value={value.continuationTargetId} disabled={!canLoadTargets || targetLoading || targetError !== null} onChange={event => onChange({ ...value, continuationTargetId: event.target.value })}>
            <option value="">{targetLoading ? "Loading native chatbots…" : "Choose an enabled chatbot"}</option>
            {selectedMissing && <option value={value.continuationTargetId} disabled>Saved chatbot · unavailable</option>}
            {choices.map(row => <option key={row.id} value={row.id}>{row.name} · {[...row.channels].join(" and ")}</option>)}
          </select>
        </label>
        {targetError && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-xs">{targetError}</p>}
        {!targetLoading && !targetError && canLoadTargets && choices.length === 0 && <p role="status" className="text-xs text-[var(--nx-muted)]">No enabled chatbots are available for these channels. Connect the account, publish a chatbot and enable its reply channels.</p>}
        {selectedMissing && !targetLoading && !targetError && <div className="nx-status-danger space-y-2 rounded-lg border p-3 text-xs"><p>The saved chatbot is disconnected, unpublished or no longer enabled for these channels.</p><button type="button" className={button} onClick={() => onChange({ ...value, continuationType: "NONE", continuationTargetId: "" })}>Remove unavailable chatbot</button></div>}
        <div className="flex flex-wrap gap-2">
          {canLoadTargets && <button type="button" className={button} disabled={targetLoading} onClick={() => setTargetRevision(current => current + 1)}>{targetLoading ? "Loading native chatbots…" : "Reload native chatbots"}</button>}
          <a className={`${button} inline-flex items-center`} href={value.continuationType === "AI_AGENT" ? "/ai-agents" : "/chatbot"} target="_blank" rel="noopener noreferrer">Open {value.continuationType === "AI_AGENT" ? "AI bots" : "visual chatbots"}</a>
        </div>
        <p className="text-xs text-[var(--nx-muted)]">Only accounts where this chatbot is enabled can run it. Opening setup keeps this unsaved editor in its current tab.</p>
      </>}
    </fieldset>
  </>;
}
