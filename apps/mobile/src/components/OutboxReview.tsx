import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { cancelQueuedMessage, listQueuedMessages, OUTBOX_CAPACITY, retryQueuedMessage, subscribeOutbox, type OutboxAccount, type QueuedTextMessage } from "../lib/outbox";
import { isOutboxAccountCurrent, sendOutboxText } from "../lib/outboxTransport";
import { usePalette } from "../theme";

export function OutboxReview({ account, conversationId, online, onReview }: {
  account: OutboxAccount; conversationId: string; online: boolean; onReview: () => Promise<boolean>;
}) {
  const colors = usePalette();
  const { tenantId, userId } = account;
  const [items, setItems] = useState<QueuedTextMessage[]>([]);
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [reviewed, setReviewed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const scope = { tenantId, userId };
        const all = await listQueuedMessages(scope);
        if (!active || !isOutboxAccountCurrent(scope)) return;
        setItems(all.filter(row => row.conversationId === conversationId)); setCount(all.length);
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : "Could not read local drafts."); }
    }
    void load();
    const unsubscribe = subscribeOutbox(() => { void load(); });
    return () => { active = false; unsubscribe(); };
  }, [tenantId, userId, conversationId]);

  async function review(item: QueuedTextMessage) {
    setBusy(true); setError(null);
    try {
      if (await onReview() && isOutboxAccountCurrent(account)) { setReviewed(item.id); setOpen(false); }
      else setError("Could not refresh this conversation. Keep this draft held until you can check it.");
    } finally { setBusy(false); }
  }
  function retry(item: QueuedTextMessage) {
    Alert.alert("Send this text again?", "Check the latest conversation first. The earlier request may already have arrived; retrying can send a duplicate. Continue only if you have checked and still want another attempt.", [
      { text: "Keep held", style: "cancel" },
      { text: "I checked — retry", onPress: () => {
        setBusy(true); setError(null); setReviewed(null);
        void retryQueuedMessage({ ...account, conversationId, id: item.id, reviewed: true,
          isCurrent: () => isOutboxAccountCurrent(account), send: sendOutboxText,
        }).then(sent => { if (!sent) setError("Send not confirmed. Review the conversation and the draft status again."); })
          .catch(cause => setError(cause instanceof Error ? cause.message : "Could not retry this draft."))
          .finally(() => setBusy(false));
      } },
    ]);
  }
  function cancel(item: QueuedTextMessage) {
    Alert.alert("Remove this local draft?", "This removes only the saved text on this device. It cannot recall a message already accepted by the server.", [
      { text: "Keep draft", style: "cancel" },
      { text: "Remove draft", style: "destructive", onPress: () => {
        if (!isOutboxAccountCurrent(account)) return;
        setBusy(true); setError(null);
        void cancelQueuedMessage(account, conversationId, item.id)
          .catch(cause => setError(cause instanceof Error ? cause.message : "Could not remove this draft."))
          .finally(() => setBusy(false));
      } },
    ]);
  }
  if (!items.length && !error) return null;
  return <View style={[styles.bar, { backgroundColor: colors.warningSoft }]}>
    <Pressable accessibilityRole="button" accessibilityLabel="Review this conversation's outbox" onPress={() => setOpen(true)} style={styles.action}>
      <Text style={{ color: colors.warning, fontWeight: "700" }}>{items.length} local drafts · {count}/{OUTBOX_CAPACITY} account capacity · Review</Text>
    </Pressable>
    {error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
    <Modal visible={open} animationType="none" onRequestClose={() => { if (!busy) setOpen(false); }}>
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>This conversation’s outbox</Text>
        <Text style={{ color: colors.textMuted }}>Drafts belong to this signed-in account and stay on this device after sign-out. Held messages never resend automatically. Check the conversation before an explicit retry.</Text>
        {error && <Text accessibilityRole="alert" style={{ color: colors.danger }}>{error}</Text>}
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => setOpen(false)} style={[styles.action, { backgroundColor: colors.surfaceMuted }]}><Text style={{ color: colors.text }}>Back to conversation</Text></Pressable>
        <ScrollView contentContainerStyle={styles.list}>
          {items.map(item => <View key={item.id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={{ color: colors.text, fontWeight: "700" }}>{item.state === "sending" ? "Submitting — not yet confirmed" : item.state === "held" ? "Needs review — send unconfirmed" : "Queued — not sent"}</Text>
            <Text selectable style={{ color: colors.text }}>{item.body}</Text>
            {item.lastError && <Text style={{ color: colors.danger }}>{item.lastError}</Text>}
            <Text style={{ color: colors.textMuted }}>{new Date(item.createdAt).toLocaleString()}</Text>
            {item.state !== "sending" && <>
              <Pressable accessibilityRole="button" disabled={busy || !online} onPress={() => void review(item)} style={[styles.action, { backgroundColor: colors.primarySoft }]}><Text style={{ color: colors.primary }}>Refresh and check conversation</Text></Pressable>
              {reviewed === item.id && <Pressable accessibilityRole="button" disabled={busy || !online} onPress={() => retry(item)} style={[styles.action, { backgroundColor: colors.primarySoft }]}><Text style={{ color: colors.primary }}>Retry reviewed draft</Text></Pressable>}
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => cancel(item)} style={[styles.action, { backgroundColor: colors.dangerSoft }]}><Text style={{ color: colors.danger }}>Remove local draft</Text></Pressable>
            </>}
          </View>)}
        </ScrollView>
        {busy && <ActivityIndicator accessibilityLabel="Updating outbox" color={colors.primary} />}
      </View>
    </Modal>
  </View>;
}
const styles = StyleSheet.create({
  bar: { paddingHorizontal: 12, paddingVertical: 4 },
  screen: { flex: 1, padding: 20, paddingTop: 56, gap: 14 },
  title: { fontSize: 22, fontWeight: "700" },
  list: { gap: 14, paddingBottom: 30 },
  card: { padding: 16, borderWidth: 1, borderRadius: 14, gap: 12 },
  action: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 12, justifyContent: "center", borderRadius: 10 },
});
