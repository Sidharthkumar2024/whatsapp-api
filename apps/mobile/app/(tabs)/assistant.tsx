import { useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { ActivityIndicator, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { GrowBar } from "../../src/components/kit/GrowBar";
import { Card, ErrorBanner, PageHeader } from "../../src/components/ui";
import { api, ApiClientError, authSession, type AuthUser } from "../../src/lib/api";
import { assistantConversationId, assistantDial, parseAssistantAnswer, type AssistantAnswer, type AssistantItem } from "../../src/lib/assistant";
import { useAuth } from "../../src/store/auth";
import { radius, space, usePalette } from "../../src/theme";

type Language = "hi" | "en";
const EXAMPLES: Record<Language, string[]> = {
  hi: ["आज किसको call करना है?", "किसका जवाब बाकी है?", "आज का हाल बताओ"],
  en: ["Whom should I call today?", "Who is waiting for a reply?", "How is today going?"],
};

export default function AssistantScreen() {
  const user = useAuth((state) => state.user);
  return user ? <Assistant key={JSON.stringify([user.tenantId, user.id])} user={user} /> : null;
}

/** Vani reads the member's own lists. It never sends a message or changes anything. */
function Assistant({ user }: { user: AuthUser }) {
  const colors = usePalette();
  const router = useRouter();
  const [language, setLanguage] = useState<Language>("hi");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const hindi = language === "hi";

  async function ask(text: string) {
    const message = text.trim();
    if (message.length < 2 || busy) return;
    const mine = ++request.current;
    const generation = authSession.generation();
    const current = () => mine === request.current && generation === authSession.generation() && useAuth.getState().user?.id === user.id;
    setQuestion(message); setBusy(true); setError(null);
    try {
      const data = parseAssistantAnswer(await api.post<unknown>("/api/v1/ai/assistant", { message, language, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
      if (!current()) return;
      if (!data) throw new ApiClientError("INVALID_ANSWER", 502, "Vani's answer could not be read. Try again.");
      setAnswer(data);
    } catch (caught) {
      if (current()) { setAnswer(null); setError(caught instanceof ApiClientError ? caught.message : "Vani could not be reached. Try again."); }
    } finally { if (current()) setBusy(false); }
  }

  const chip = (text: string) => (
    <Pressable key={text} accessibilityRole="button" onPress={() => void ask(text)} style={({ pressed }) => [styles.chip, { backgroundColor: colors.surface, borderColor: colors.border }, pressed && styles.pressed]}>
      <Text style={[styles.chipText, { color: colors.text }]}>{text}</Text>
    </Pressable>
  );

  const person = (item: AssistantItem, key: number) => {
    const conversation = assistantConversationId(item.href);
    const dial = assistantDial(item.phoneNumber);
    return (
      <View key={key} style={[styles.person, { borderTopColor: colors.border }, key === 0 && styles.first]}>
        <Pressable accessibilityRole={conversation ? "button" : undefined} accessibilityHint={conversation ? "Opens this chat" : undefined} disabled={!conversation} onPress={() => conversation && router.push(`/conversations/${conversation}`)} style={styles.personCopy}>
          <Text numberOfLines={1} style={[styles.personName, { color: colors.text }]}>{item.name}</Text>
          <Text numberOfLines={1} style={[styles.small, { color: colors.textMuted }]}>{item.detail}</Text>
        </Pressable>
        {dial && <Pressable accessibilityRole="button" accessibilityLabel={`Call ${item.name}`} onPress={() => void Linking.openURL(`tel:${dial}`).catch(() => setError("This device could not open the phone dialer."))} style={({ pressed }) => [styles.call, { backgroundColor: colors.primarySoft }, pressed && styles.pressed]}><Ionicons name="call" size={18} color={colors.primaryStrong} /></Pressable>}
      </View>
    );
  };

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.flex, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <PageHeader title="Vani" subtitle={hindi ? "अपने काम के बारे में पूछें। Vani कुछ भेजती या बदलती नहीं।" : "Ask about your work. Vani never sends or changes anything."} action={
            <Pressable accessibilityRole="button" accessibilityLabel={hindi ? "Switch to English" : "Switch to Hindi"} onPress={() => setLanguage(hindi ? "en" : "hi")} style={({ pressed }) => [styles.language, { backgroundColor: colors.primarySoft }, pressed && styles.pressed]}><Text style={[styles.languageText, { color: colors.primaryStrong }]}>{hindi ? "English" : "हिन्दी"}</Text></Pressable>
          } />
          {error && <ErrorBanner message={error} />}
          {!answer && !busy && <View style={styles.chips}>{EXAMPLES[language].map(chip)}</View>}
          {busy && <View style={styles.busy}><ActivityIndicator color={colors.primary} /><Text style={{ color: colors.textMuted }}>{hindi ? "देख रही हूँ…" : "Checking…"}</Text></View>}
          {answer && !busy && <>
            <Text accessibilityLiveRegion="polite" style={[styles.reply, { color: colors.text }]}>{answer.reply}</Text>
            {answer.metrics.length > 0 && <View style={styles.metrics}>{answer.metrics.map((metric) => <Card key={metric.label} style={styles.metric}><Text style={[styles.value, { color: colors.text }]}>{metric.value}</Text><Text style={[styles.small, { color: colors.textMuted }]}>{metric.label}</Text></Card>)}</View>}
            {answer.chart && <Card><Text style={[styles.heading, { color: colors.text }]}>{answer.chart.title}</Text>{answer.chart.rows.map((row) => {
              const most = Math.max(1, ...row.values.map((item) => item.value));
              return <View key={row.href} style={styles.chartRow}><Text numberOfLines={1} style={[styles.personName, { color: colors.text }]}>{row.label}</Text>{row.values.map((item) => <View key={item.label} accessible accessibilityLabel={`${item.label} ${item.value}`} style={styles.barRow}><Text style={[styles.barLabel, { color: colors.textMuted }]}>{item.label}</Text><GrowBar share={item.value / most} /><Text style={[styles.barValue, { color: colors.text }]}>{item.value}</Text></View>)}</View>;
            })}</Card>}
            {answer.groups.map((group) => <Card key={group.title}><Text style={[styles.heading, { color: colors.text }]}>{group.title} · {group.total}</Text>{group.items.map(person)}</Card>)}
            {(answer.intent === "draft" || answer.intent === "make_image") && <Text style={[styles.small, { color: colors.textMuted }]}>{hindi ? "लिखने और image बनाने का काम अभी web पर होता है।" : "Writing and images open in the web workspace for now."}</Text>}
            {answer.next.length > 0 && <View style={styles.chips}>{answer.next.map(chip)}</View>}
          </>}
        </ScrollView>
        <View style={[styles.composer, { backgroundColor: colors.surface, borderColor: colors.controlBorder }]}>
          <TextInput accessibilityLabel="Your question" value={question} onChangeText={setQuestion} onSubmitEditing={() => void ask(question)} maxLength={500} returnKeyType="send" placeholder={hindi ? "अपना सवाल लिखें" : "Type your question"} placeholderTextColor={colors.textMuted} style={[styles.input, { color: colors.text }]} />
          <Pressable accessibilityRole="button" accessibilityLabel="Ask Vani" disabled={busy || question.trim().length < 2} onPress={() => void ask(question)} style={({ pressed }) => [styles.send, { backgroundColor: colors.primaryStrong }, (busy || question.trim().length < 2) && styles.off, pressed && styles.pressed]}><Ionicons name="arrow-up" size={20} color={colors.onPrimary} /></Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 }, content: { padding: space.lg, gap: space.lg }, pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] }, off: { opacity: 0.45 },
  language: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: radius.pill }, languageText: { fontSize: 13, fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm }, chip: { minHeight: 44, justifyContent: "center", borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 8 }, chipText: { fontSize: 14, fontWeight: "600" },
  busy: { flexDirection: "row", alignItems: "center", gap: space.sm }, reply: { fontSize: 18, lineHeight: 27, fontWeight: "600" },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: space.sm }, metric: { flexGrow: 1, flexBasis: "46%", padding: 14 }, value: { fontSize: 26, fontWeight: "800" }, small: { fontSize: 13, lineHeight: 19 },
  heading: { fontSize: 15, fontWeight: "800", marginBottom: 6 }, person: { flexDirection: "row", alignItems: "center", gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, minHeight: 60 }, first: { borderTopWidth: 0 },
  personCopy: { flex: 1, minHeight: 48, justifyContent: "center" }, personName: { fontSize: 15, fontWeight: "700" }, call: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  chartRow: { gap: 7, paddingVertical: 10 }, barRow: { flexDirection: "row", alignItems: "center", gap: space.sm }, barLabel: { width: 78, fontSize: 12 }, barValue: { minWidth: 40, textAlign: "right", fontSize: 13, fontWeight: "700" },
  composer: { flexDirection: "row", alignItems: "center", marginHorizontal: 16, marginBottom: 4, borderWidth: 1, borderRadius: 26, paddingLeft: 16, paddingRight: 4 }, input: { flex: 1, minHeight: 50, fontSize: 15 }, send: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
