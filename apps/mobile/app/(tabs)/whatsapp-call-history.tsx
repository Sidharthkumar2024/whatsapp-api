import { useCallback, useRef, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { WHATSAPP_HISTORY_STATUSES, whatsAppHistoryDuration, whatsAppHistoryQuery, whatsAppHistoryStatus, whatsAppHistoryTone, type WhatsAppHistoryFilters, type WhatsAppHistoryResponse } from "@nexaflow/shared";
import { Badge, Card, IconButton, PageHeader, PrimaryButton, Screen } from "../../src/components/ui";
import { callAccount, callRequest, type CallAccount } from "../../src/lib/callAccount";
import { useAuth } from "../../src/store/auth";
import { radius, space, usePalette } from "../../src/theme";

const empty: WhatsAppHistoryFilters = { numberId: "", status: "", from: "", to: "" };
const endpoint = "/api/v1/whatsapp-calls";
export default function WhatsAppCallHistoryScreen() {
  const user = useAuth(state => state.user), account = callAccount(user), colors = usePalette();
  if (!account) return <Screen edges={["top", "left", "right", "bottom"]}><PageHeader title="WhatsApp call history" /><Card><Text style={{ color: colors.text }}>Your role does not have access to WhatsApp call history.</Text></Card></Screen>;
  return <CallHistory key={account.key} account={account} />;
}

function CallHistory({ account }: { account: CallAccount }) {
  const colors = usePalette(), router = useRouter();
  const [data, setData] = useState<WhatsAppHistoryResponse | null>(null);
  const [draft, setDraft] = useState<WhatsAppHistoryFilters>(empty), [filters, setFilters] = useState<WhatsAppHistoryFilters>(empty);
  const [page, setPage] = useState(1), [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true), [disabled, setDisabled] = useState(false), [error, setError] = useState("");
  const generation = useRef(0);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  useFocusEffect(useCallback(() => {
    let active = true;
    const ticket = ++generation.current;
    const current = () => active && generation.current === ticket && callAccount(useAuth.getState().user)?.key === account.key;
    setLoading(true); setData(null); setError(""); setDisabled(false);
    void (async () => {
      try {
        const discovery = await callRequest<{ enabled: boolean }>(account, current, "get", `${endpoint}/discovery`);
        if (!current()) return;
        if (discovery.enabled !== true) { setDisabled(true); return; }
        const result = await callRequest<WhatsAppHistoryResponse>(account, current, "get", `${endpoint}/history?${whatsAppHistoryQuery(filters, page, 15)}`);
        if (current()) setData(result);
      } catch (reason) { if (current()) setError(reason instanceof Error ? reason.message : "Call history could not be loaded."); }
      finally { if (current()) setLoading(false); }
    })();
    return () => { active = false; generation.current += 1; };
  }, [account, filters, page, revision]));
  const patch = (value: Partial<WhatsAppHistoryFilters>) => setDraft(old => ({ ...old, ...value }));
  const apply = () => {
    try { whatsAppHistoryQuery(draft); setPage(1); setError(""); setFilters({ ...draft }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Check the selected dates."); }
  };
  const choice = (key: string, label: string, selected: boolean, onPress: () => void) => <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected, disabled: loading }} disabled={loading} onPress={onPress} style={[styles.choice, { backgroundColor: selected ? colors.primarySoft : colors.surface, borderColor: selected ? colors.primary : colors.border }]}><Text style={{ color: selected ? colors.primaryStrong : colors.text, fontSize: 13, fontWeight: "600" }}>{label}</Text></Pressable>;

  return <Screen edges={["top", "left", "right", "bottom"]}>
    <View style={styles.back}><IconButton icon="arrow-back" label="Back to WhatsApp Calling" onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/whatsapp-calling")} /></View>
    <PageHeader title="WhatsApp call history" eyebrow="Incoming calls · Beta" subtitle="Recorded calls on numbers and conversations you can access." />
    <Card muted><Text style={[styles.body, { color: colors.textMuted }]}>Reading history does not open your microphone or start a call. Times and inclusive date filters use {timezone}. Android call audio remains foreground-only.</Text></Card>
    <Card>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Filter calls</Text>
      <Text style={[styles.label, { color: colors.textMuted }]}>Number</Text>
      <View style={styles.choices}>{choice("all-numbers", "All accessible numbers", !draft.numberId, () => patch({ numberId: "" }))}{data?.numbers.map(number => choice(number.id, number.label + (number.phone ? ` · ${number.phone}` : ""), draft.numberId === number.id, () => patch({ numberId: number.id })))}</View>
      <Text style={[styles.label, { color: colors.textMuted }]}>Status</Text>
      <View style={styles.choices}>{WHATSAPP_HISTORY_STATUSES.map(status => choice(status.value || "all-statuses", status.label, draft.status === status.value, () => patch({ status: status.value })))}</View>
      <View style={styles.dateRow}>{(["from", "to"] as const).map(name => <View key={name} style={styles.dateField}><Text style={[styles.label, { color: colors.textMuted }]}>{name === "from" ? "From" : "To"}</Text><TextInput accessibilityLabel={name === "from" ? "From date, YYYY-MM-DD" : "To date, YYYY-MM-DD"} placeholder="YYYY-MM-DD" placeholderTextColor={colors.textMuted} value={draft[name]} editable={!loading} autoCapitalize="none" autoCorrect={false} maxLength={10} keyboardType="numbers-and-punctuation" onChangeText={text => patch({ [name]: text })} style={[styles.input, { borderColor: colors.controlBorder, color: colors.text, backgroundColor: colors.surface }]} /></View>)}</View>
      <View style={styles.actions}><PrimaryButton label="Apply filters" disabled={loading || disabled} onPress={apply} /><PrimaryButton label="Clear filters" disabled={loading} onPress={() => { setDraft(empty); setFilters(empty); setPage(1); }} /><PrimaryButton label="Refresh" busy={loading} onPress={() => setRevision(value => value + 1)} /></View>
    </Card>
    {error && <Card><Text accessibilityRole="alert" style={[styles.body, { color: colors.danger }]}>{error}</Text></Card>}
    {loading ? <ActivityIndicator accessibilityLabel="Loading WhatsApp call history" color={colors.primary} /> : disabled ? <Card><Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>Calling is unavailable for this account</Text><Text style={[styles.body, { color: colors.textMuted }]}>Platform rollout, role permissions and Meta number setup must be completed. No call history or audio was requested after that availability check.</Text></Card> : data && data.calls.length ? data.calls.map(call => <Card key={call.id}>
      <View style={styles.callTitle}><Text style={[styles.heading, styles.callName, { color: colors.text }]}>{call.caller}</Text><Badge label={whatsAppHistoryStatus(call)} tone={whatsAppHistoryTone(call)} /></View>
      <Text style={[styles.body, { color: colors.textMuted }]}>{new Date(call.createdAt).toLocaleString()}</Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>Agent: {call.agent?.name || "—"}</Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>Number: {call.number?.label || "WhatsApp number"}{call.number?.phone ? ` · ${call.number.phone}` : ""}</Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>Length: {whatsAppHistoryDuration(call.durationSeconds)}</Text>
      {call.conversationId ? <PrimaryButton label="Open chat" icon="chatbubble-outline" onPress={() => router.push({ pathname: "/conversations/[id]", params: { id: call.conversationId! } })} /> : <Text style={[styles.body, { color: colors.textMuted }]}>No linked chat</Text>}
    </Card>) : !error && <Card><Text style={[styles.heading, { color: colors.text }]}>No calls in this view</Text><Text style={[styles.body, { color: colors.textMuted }]}>Try another date range or number. Only recorded calls within your current access appear here.</Text></Card>}
    {data && <Card><Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.textMuted }]}>Page {data.page} of {Math.max(1, data.totalPages)} · {data.total} calls</Text><View style={styles.actions}><PrimaryButton label="Previous page" disabled={loading || data.page <= 1} onPress={() => setPage(value => Math.max(1, value - 1))} /><PrimaryButton label="Next page" disabled={loading || data.page >= data.totalPages} onPress={() => setPage(value => value + 1)} /></View></Card>}
  </Screen>;
}

const styles = StyleSheet.create({ back: { alignSelf: "flex-start" }, heading: { fontSize: 16, lineHeight: 23, fontWeight: "700" }, label: { fontSize: 13, fontWeight: "600", marginTop: space.md, marginBottom: space.sm }, body: { fontSize: 14, lineHeight: 21, marginBottom: space.sm }, choices: { flexDirection: "row", flexWrap: "wrap", gap: space.sm }, choice: { minHeight: 44, justifyContent: "center", maxWidth: "100%", borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm }, dateRow: { flexDirection: "row", flexWrap: "wrap", gap: space.md }, dateField: { flex: 1, minWidth: 130 }, input: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, fontSize: 14 }, actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.md }, callTitle: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: space.sm }, callName: { flexShrink: 1 } });
