/**
 * Every write a page sends reports here, so one shared card can confirm the
 * button the person pressed. Pages do not have to remember to say "saved".
 */
export type SaveSignal =
  | { phase: "start" }
  | { phase: "ok" }
  | { phase: "failed"; message: string };

type Listener = (signal: SaveSignal) => void;
const listeners = new Set<Listener>();

export function reportSave(signal: SaveSignal): void {
  for (const listener of listeners) listener(signal);
}

export function onSaveSignal(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const RESULTS: Array<[RegExp, string]> = [
  [/^save\b.*\bdraft/i, "Draft saved successfully"],
  [/^(save|update|apply|store)\b/i, "Saved successfully"],
  [/^create\b/i, "Created successfully"],
  [/^add\b/i, "Added successfully"],
  [/^(delete|yes, delete|confirm delete)\b/i, "Deleted successfully"],
  [/^remove\b/i, "Removed successfully"],
  [/^(enable|turn on|activate|resume)\b/i, "Turned on successfully"],
  [/^(disable|turn off|deactivate|pause)\b/i, "Turned off successfully"],
  [/^archive\b/i, "Archived successfully"],
  [/^(duplicate|copy)\b/i, "Copied successfully"],
  [/^(assign|reassign)\b/i, "Assigned successfully"],
];

/** The words for a finished button press, or null when the button promises something else (send, test, preview). */
export function saveResultFor(label: string): string | null {
  const words = label.replace(/\s+/g, " ").trim();
  return RESULTS.find(([pattern]) => pattern.test(words))?.[1] ?? null;
}

export interface ConnectedAccount { name: string; detail?: string }

type ConnectedListener = (account: ConnectedAccount) => void;
const connectedListeners = new Set<ConnectedListener>();
let waiting: ConnectedAccount | null = null;

/**
 * Call once an account is really connected, never when a sign-in only started.
 * A page can report while the app is still mounting after a provider redirect, so the last report waits for its popup.
 */
export function reportConnected(name: string, detail?: string): void {
  const account = { name, detail };
  if (!connectedListeners.size) { waiting = account; return; }
  for (const listener of connectedListeners) listener(account);
}

export function onConnected(listener: ConnectedListener, replay = false): () => void {
  connectedListeners.add(listener);
  if (replay && waiting) { const account = waiting; waiting = null; listener(account); }
  return () => { connectedListeners.delete(listener); };
}
