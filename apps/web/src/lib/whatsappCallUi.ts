"use client";

import { useSyncExternalStore } from "react";

/** Lets a chat start a call without knowing about the call panel, which lives at the app root. */
export const START_WHATSAPP_CALL_EVENT = "nexaflow:start-whatsapp-call";
export interface StartWhatsAppCall { conversationId: string; name: string }

let enabled = false;
const listeners = new Set<() => void>();
export function setWhatsAppCallsEnabled(value: boolean) {
  if (enabled === value) return;
  enabled = value;
  listeners.forEach(listener => listener());
}
export function useWhatsAppCallsEnabled() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => enabled, () => false);
}
export function startWhatsAppCall(detail: StartWhatsAppCall) {
  window.dispatchEvent(new CustomEvent<StartWhatsAppCall>(START_WHATSAPP_CALL_EVENT, { detail }));
}
