import { API_BASE } from "./api";
import { callTokenClaims, type CallAccount } from "./callAccount";
interface IncomingCall { status: string; expiresAt: string; answerAvailable?: boolean; ringForMe?: boolean }
export function canAnswerNativeCall(call: IncomingCall, now: number): boolean {
  return call.status === "RINGING" && call.answerAvailable !== false && Date.parse(call.expiresAt) > now;
}
export function shouldRingNativeCall(call: IncomingCall, now: number): boolean {
  return canAnswerNativeCall(call, now) && call.ringForMe !== false;
}
/** Non-secret presence identifier only; authorization and call claims use separate server controls. */
export function newCallPanelId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
    const value = Math.floor(Math.random() * 16);
    return (char === "x" ? value : (value & 3) | 8).toString(16);
  });
}
const pending = new Map<string, Promise<void>>();
/** Preserve same-panel ordering: a delayed ready:true must settle before ready:false cleanup. */
export function queueCallPresence(panelId: string, operation: () => Promise<void>): Promise<void> {
  const result = (pending.get(panelId) ?? Promise.resolve()).then(operation, operation);
  const settled = result.catch(() => undefined); pending.set(panelId, settled);
  void settled.then(() => { if (pending.get(panelId) === settled) pending.delete(panelId); });
  return result;
}
/** One hardcoded idempotent cleanup, pinned to the previous member. Never reads a replacement bearer. */
export async function removeCallPresence(account: CallAccount, panelId: string, capturedToken?: string): Promise<void> {
  return queueCallPresence(panelId, async () => {
  const claims = callTokenClaims(capturedToken ?? null);
  if (!capturedToken || claims?.account.key !== account.key || claims.expiresAt <= Date.now()) return;
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 3000);
  try {
    await fetch(`${API_BASE}/api/v1/whatsapp-calls/panel-presence`, {
      method: "POST", credentials: "omit", signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${capturedToken}` },
      body: JSON.stringify({ panelId, ready: false }),
    });
  } catch { /* Presence TTL is the fallback; never retry this with another account. */ }
  finally { clearTimeout(timer); }
  });
}
