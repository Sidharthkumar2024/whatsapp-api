import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { io, type Socket } from "socket.io-client";
import { API_BASE, tokenStore } from "../lib/api";
import { PARTNER_APP_BRAND } from "../lib/appBrand";
import { callAccount, callRequest, callTokenClaims, type CallAccount } from "../lib/callAccount";
import { NativeCallRtc, type CallPlatform, type NativeCallPhase } from "../lib/callRtc";
import { callingPlatform, nativeCallingSupported } from "../lib/callingPlatform";
import { canAnswerNativeCall, newCallPanelId, queueCallPresence, removeCallPresence, shouldRingNativeCall } from "../lib/callPresence";
import { retainSelectedCall } from "../lib/callHistory";
import { useAuth } from "../store/auth";
import { radius, usePalette } from "../theme";

interface CallItem { id: string; numberId: string | null; conversationId: string | null; caller: string; status: string; connectedAt: string | null; createdAt: string; durationSeconds: number | null; expiresAt: string; endReason: string | null; claimedByMe?: boolean; answerAvailable?: boolean; ringForMe?: boolean }
interface NumberItem { id: string; label: string; phone?: string }
interface Session { account: CallAccount; active: boolean; online: boolean; foreground: boolean; answering?: boolean; panelId: string; lastPresence: number; capturedToken?: string; rtc?: NativeCallRtc; selected?: string; socket?: Socket; ice: Parameters<CallPlatform["peer"]>[0] }
const base = "/api/v1/whatsapp-calls";
const live = ["RINGING", "CLAIMED", "PRE_ACCEPTING", "PRE_ACCEPTED", "ACCEPTING", "CONNECTED"];

function CallButton({ title, action, danger = false, disabled = false }: { title: string; action: () => void; danger?: boolean; disabled?: boolean }) {
  const colors = usePalette();
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={action} style={[styles.button, { backgroundColor: danger ? colors.dangerSoft : colors.primarySoft, opacity: disabled ? 0.5 : 1 }]}><Text style={{ color: danger ? colors.danger : colors.primaryStrong, fontWeight: "700" }}>{title}</Text></Pressable>;
}

/** Root-mounted Android foreground controls; no background ringing or persisted signalling. */
export function ForegroundCalling() {
  const user = useAuth(state => state.user), ready = useAuth(state => !state.hydrating && !state.signingIn);
  const account = callAccount(user);
  if (!ready || !account || !nativeCallingSupported()) return null;
  return <AccountCalling key={account.key} account={account} />;
}
function AccountCalling({ account }: { account: CallAccount }) {
  const key = account.key;
  const colors = usePalette(), insets = useSafeAreaInsets(), router = useRouter();
  const session = useRef<Session | undefined>(undefined);
  const [enabled, setEnabled] = useState(false), [open, setOpen] = useState(false);
  const [calls, setCalls] = useState<CallItem[]>([]), [numbers, setNumbers] = useState<NumberItem[]>([]);
  const [phase, setPhase] = useState<NativeCallPhase>(), [selected, setSelected] = useState<string>();
  const [error, setError] = useState(""), [muted, setMuted] = useState(false), [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(() => Date.now()), [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const seen = useRef(new Set<string>()), dismissed = useRef(new Set<string>());
  const identity = (s: Session) => s.active && session.current === s && callAccount(useAuth.getState().user)?.key === s.account.key;
  const interactive = (s: Session) => identity(s) && s.foreground && s.online;
  const request = <T,>(s: Session, method: "get" | "post", path: string, body?: unknown, cleanup = false) => callRequest<T>(s.account, () => cleanup ? identity(s) : interactive(s), method, path, body);
  const stop = (s: Session, message: string) => {
    s.lastPresence = 0;
    void removeCallPresence(s.account, s.panelId, s.capturedToken);
    s.rtc?.closeLocal();
    void s.rtc?.end();
    if (identity(s)) { s.answering = false; setBusy(false); setError(message); }
  };
  useEffect(() => {
    const s: Session = { account, active: true, online: true, foreground: AppState.currentState === "active", panelId: newCallPanelId(), lastPresence: 0, ice: [] };
    session.current = s;
    let refreshing = false, sequence = 0;
    const refresh = async () => {
      if (refreshing || !interactive(s)) return;
      refreshing = true; const requestId = ++sequence;
      try {
        const discovery = await request<{ enabled: boolean; iceServers?: Session["ice"] }>(s, "get", `${base}/discovery`);
        if (!interactive(s) || requestId !== sequence) return;
        if (!discovery.enabled) { stop(s, ""); setEnabled(false); setCalls([]); setNumbers([]); setOpen(false); return; }
        const token = await tokenStore.getAccess();
        if (!interactive(s) || callTokenClaims(token)?.account.key !== s.account.key) return;
        s.capturedToken = token ?? undefined;
        if (Date.now() - s.lastPresence >= 15_000) {
          // Old core APIs may not expose policy/presence yet. Unknown Redis is not offline.
          s.lastPresence = Date.now();
          await queueCallPresence(s.panelId, async () => { if (interactive(s)) await request(s, "post", `${base}/panel-presence`, { panelId: s.panelId, ready: true }); }).catch(() => undefined);
          if (!interactive(s)) return;
        }
        const data = await request<{ calls: CallItem[]; numbers: NumberItem[] }>(s, "get", base);
        data.calls = await retainSelectedCall(data.calls, s.selected, id => request<CallItem>(s, "get", `${base}/${encodeURIComponent(id)}`));
        if (!interactive(s) || requestId !== sequence) return;
        s.ice = discovery.iceServers ?? []; setEnabled(true); setCalls(data.calls); setNumbers(data.numbers);
        const current = data.calls.find(call => call.id === s.selected);
        if (s.selected && (!current || !live.includes(current.status))) s.rtc?.closeLocal();
        const newRing = data.calls.some(call => shouldRingNativeCall(call, Date.now()) && !seen.current.has(call.id) && !dismissed.current.has(call.id));
        for (const call of data.calls) if (shouldRingNativeCall(call, Date.now())) seen.current.add(call.id);
        if (newRing) setOpen(true);
        if (!s.socket) {
          s.socket = io(API_BASE, { path: "/realtime", auth: { token }, transports: ["websocket"], reconnection: true });
          s.socket.on("whatsapp-call:refresh", () => { void refresh(); });
        } else { s.socket.auth = { token }; if (!s.socket.connected) s.socket.connect(); }
      } catch {
        if (identity(s)) { stop(s, "Call access could not be verified. Reopen the app after your connection or sign-in recovers."); setEnabled(false); setCalls([]); setNumbers([]); setOpen(false); }
      } finally { refreshing = false; }
    };
    const auth = useAuth.subscribe(state => {
      if (callAccount(state.user)?.key !== s.account.key) {
        // Synchronous privacy boundary, before React navigates to another account.
        void removeCallPresence(s.account, s.panelId, s.capturedToken);
        s.rtc?.closeLocal(); s.socket?.disconnect(); s.active = false;
        setEnabled(false); setCalls([]); setNumbers([]); setOpen(false);
      }
    });
    const app = AppState.addEventListener("change", state => {
      s.foreground = state === "active";
      if (!s.foreground) stop(s, `Call audio stopped because ${PARTNER_APP_BRAND?.appName ?? "Nexa Flow"} left the foreground.`);
      else void refresh();
    });
    const network = NetInfo.addEventListener(state => {
      s.online = state.isConnected !== false && state.isInternetReachable !== false;
      if (!s.online) stop(s, "Call audio stopped because the connection was lost. End confirmation may be pending.");
      else void refresh();
    });
    const timer = setInterval(() => { setClock(Date.now()); void refresh(); }, 3000);
    void refresh();
    return () => { void removeCallPresence(s.account, s.panelId, s.capturedToken); s.rtc?.closeLocal(); void s.rtc?.end(); s.active = false; s.socket?.disconnect(); auth(); app.remove(); network(); clearInterval(timer); if (session.current === s) session.current = undefined; };
    // The identity key is deliberate: token rotation or profile refresh must not close media.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const answer = async (call: CallItem) => {
    const s = session.current;
    if (!s || !interactive(s) || s.answering || call.answerAvailable === false) return;
    s.answering = true; setBusy(true); setError(""); setMuted(false); setSelected(call.id); s.selected = call.id;
    let platform: CallPlatform;
    try { platform = callingPlatform(); }
    catch { s.answering = false; setBusy(false); setError("This Android build cannot open WhatsApp call audio. Install a supported Android build first."); return; }
    const path = `${base}/${encodeURIComponent(call.id)}`;
    const signal = <T,>(target: string, body: unknown) => callRequest<T>(s.account, () => interactive(s) && s.rtc === transport, "post", target, body);
    const transport: NativeCallRtc = new NativeCallRtc(platform, {
      claim: () => signal(`${path}/claim`, {}),
      preAccept: (claimToken, answer) => signal(`${path}/pre-accept`, { claimToken, answer }),
      accept: claimToken => signal(`${path}/accept`, { claimToken }),
      heartbeat: claimToken => signal(`${path}/heartbeat`, { claimToken }),
      end: claimToken => request(s, "post", `${path}/end`, { claimToken }, true),
    }, s.ice, () => interactive(s) && s.rtc === transport, next => { if (identity(s) && s.rtc === transport) { setPhase(next); if (next === "ended") { s.answering = false; setBusy(false); } } });
    s.rtc = transport;
    try { await transport.answer(); }
    catch (reason) { if (identity(s) && s.rtc === transport) { s.answering = false; setBusy(false); setError(reason instanceof Error ? reason.message : "Call setup failed."); } }
  };
  const decline = async (call: CallItem) => {
    const s = session.current; if (!s || !interactive(s)) return;
    setError("");
    try { const result = await request<{ ended: boolean }>(s, "post", `${base}/${encodeURIComponent(call.id)}/end`, {}); if (identity(s)) { dismissed.current.add(call.id); setDismissedIds([...dismissed.current]); setCalls(old => old.filter(row => row.id !== call.id)); if (!result.ended) setError("End confirmation is pending. The server will retry cleanup."); } }
    catch { if (identity(s)) setError("Decline was not confirmed. Check the recent call status before trying again."); }
  };
  const hangup = async () => {
    const s = session.current; if (!s) return;
    const ended = await s.rtc?.end(); if (identity(s) && !ended) setError("Microphone stopped. End confirmation is pending; the server will retry cleanup.");
  };
  if (!enabled || (!numbers.length && !calls.length)) return null;
  const ringing = calls.filter(call => canAnswerNativeCall(call, clock) && !dismissedIds.includes(call.id));
  const current = calls.find(call => call.id === selected);
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="Open WhatsApp calls" onPress={() => setOpen(true)} style={[styles.pill, { bottom: insets.bottom + 78, backgroundColor: colors.elevated, borderColor: colors.border }]}><Text style={{ color: colors.text, fontWeight: "700" }}>☎ {phase === "connected" ? "Call connected" : "WhatsApp Calling · Beta"}{ringing.length ? ` · ${ringing.length} incoming` : ""}</Text></Pressable>
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={[styles.backdrop, { backgroundColor: colors.overlay, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}><View accessibilityViewIsModal style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.heading}><Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>WhatsApp Calling · Beta</Text><CallButton title="Close" action={() => setOpen(false)} /></View>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={{ color: colors.textMuted }}>Incoming human voice calls through Meta. Keep this Android app open while answering; leaving the foreground stops audio. Background ringing is not supported in this build.</Text>
          {!!error && <View accessibilityLiveRegion="polite" style={[styles.card, { backgroundColor: colors.warningSoft }]}><Text style={{ color: colors.warning }}>{error}</Text>{error.includes("permission") && <CallButton title="Open app settings" action={() => { void Linking.openSettings(); }} />}</View>}
          {phase && phase !== "ended" && <View style={[styles.card, { backgroundColor: colors.surfaceMuted }]}><Text style={[styles.title, { color: colors.text }]}>{current?.caller ?? "WhatsApp caller"}</Text><Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>{phase === "microphone" ? "Waiting for microphone permission" : phase === "connecting" ? "Connecting · microphone muted" : `Connected · ${Math.max(0, Math.floor((clock - Date.parse(current?.connectedAt ?? new Date(clock).toISOString())) / 1000))}s`}</Text>{phase !== "connected" && <ActivityIndicator color={colors.primary} />}<View style={styles.actions}>{phase === "connected" && <CallButton title={muted ? "Unmute" : "Mute"} action={() => { session.current?.rtc?.mute(!muted); setMuted(!muted); }} />}<CallButton danger title="Hang up" action={() => { void hangup(); }} />{current?.conversationId && <CallButton title="Open chat" action={() => { setOpen(false); router.push(`/conversations/${current.conversationId}`); }} />}</View></View>}
          {ringing.map(call => <View key={call.id} style={[styles.card, { backgroundColor: colors.primarySoft }]}><Text style={[styles.title, { color: colors.text }]}>Incoming · {call.caller}</Text><Text style={{ color: colors.textMuted }}>{numbers.find(number => number.id === call.numberId)?.label ?? "WhatsApp number"}</Text><View style={styles.actions}><CallButton title="Answer" disabled={busy} action={() => { void answer(call); }} /><CallButton title="Decline" danger action={() => { void decline(call); }} /><CallButton title="Not now" action={() => { dismissed.current.add(call.id); setDismissedIds([...dismissed.current]); setOpen(false); }} /></View></View>)}
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Recent calls</Text><Text style={{ color: colors.textMuted }}>Latest 50 calls visible to your role. No calls are recorded.</Text>
          {calls.length === 0 && <Text style={{ color: colors.textMuted }}>No incoming calls yet. Starting an outgoing WhatsApp call is coming soon.</Text>}
          {calls.map(call => <View key={call.id} style={[styles.card, { borderColor: colors.border, borderWidth: 1 }]}><Text style={{ color: colors.text, fontWeight: "700" }}>{call.caller}</Text><Text style={{ color: colors.textMuted }}>{call.status === "ENDING" ? "End confirmation pending" : call.endReason === "termination_unconfirmed" ? "End unconfirmed" : call.status} · {new Date(call.createdAt).toLocaleString()}</Text></View>)}
        </ScrollView>
      </View></View>
    </Modal>
  </>;
}
const styles = StyleSheet.create({
  pill: { position: "absolute", right: 12, minHeight: 48, justifyContent: "center", paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1, elevation: 6 },
  backdrop: { flex: 1, paddingHorizontal: 12, justifyContent: "center" }, panel: { maxHeight: "100%", borderWidth: 1, borderRadius: radius.xl, overflow: "hidden" },
  heading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16, gap: 8 }, title: { fontSize: 18, fontWeight: "700" }, content: { padding: 16, paddingTop: 0, gap: 12 },
  card: { padding: 14, borderRadius: radius.md, gap: 8 }, actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, button: { minHeight: 48, minWidth: 64, justifyContent: "center", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.md },
});
