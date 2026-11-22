import { useCallback, useEffect, useMemo, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Avatar } from "../../src/components/ui";
import { canViewAssignedAgentTasks } from "../../src/lib/agentTasks";
import { api, ApiClientError } from "../../src/lib/api";
import { conversationPreview } from "../../src/lib/chatFormat";
import { subscribe } from "../../src/lib/socket";
import { useAuth } from "../../src/store/auth";
import { radius, shadow, usePalette } from "../../src/theme";

interface Conversation {
  id: string;
  isActive: boolean;
  labels: string[];
  unreadCount?: number;
  lastMessageAt: string | null;
  agent?: { id: string; name: string } | null;
  contact: { id: string; name: string; phoneNumber: string; avatar?: string | null };
  messages?: {
    content: string;
    direction: "INBOUND" | "OUTBOUND";
    mediaType?: string | null;
  }[];
  lastMessage?: {
    content: string;
    direction: "INBOUND" | "OUTBOUND";
    mediaType?: string | null;
  } | null;
}

type InboxFilter = "ALL" | "UNREAD";

function relativeTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function errorMessage(error: unknown): string {
  return error instanceof ApiClientError ? error.message : "Unable to load chats.";
}

function lastMessage(item: Conversation) {
  return item.lastMessage ?? item.messages?.[0] ?? null;
}

export default function InboxScreen() {
  const colors = usePalette();
  const router = useRouter();
  const user = useAuth((state) => state.user)!;
  const signOut = useAuth((state) => state.signOut);
  const [items, setItems] = useState<Conversation[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<InboxFilter>("ALL");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems(await api.get<Conversation[]>("/api/v1/conversations?limit=100&isActive=true"));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  useEffect(() => {
    const refresh = () => void load();
    const unsubscribeReceived = subscribe("message:received", refresh);
    const unsubscribeSent = subscribe("message:sent", refresh);
    const unsubscribeUpdated = subscribe("conversation:updated", refresh);
    return () => {
      unsubscribeReceived();
      unsubscribeSent();
      unsubscribeUpdated();
    };
  }, [load]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "UNREAD" && (item.unreadCount ?? 0) === 0) return false;
      if (!needle) return true;
      const message = lastMessage(item);
      return [item.contact.name, item.contact.phoneNumber, message?.content ?? "", ...item.labels]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [filter, items, query]);

  const unread = items.reduce((total, item) => total + (item.unreadCount ?? 0), 0);

  function confirmSignOut() {
    setMenuOpen(false);
    Alert.alert("Sign out?", "This device will stop receiving workspace notifications.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: () => void signOut().then(() => router.replace("/login")),
      },
    ]);
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <Image source={require("../../assets/icon.png")} style={styles.logo} />
          <View style={styles.headerCopy}>
            <Text style={[styles.title, { color: colors.text }]}>Chats</Text>
            <View style={styles.liveRow}>
              <View style={[styles.liveDot, { backgroundColor: colors.primary }]} />
              <Text style={[styles.liveText, { color: colors.textMuted }]}>WhatsApp inbox · live</Text>
            </View>
          </View>
        </View>
        <View style={styles.headerActions}>
          {canViewAssignedAgentTasks(user) && (
            <Pressable
              accessibilityLabel="Open agent tasks"
              accessibilityRole="button"
              onPress={() => router.push("/(tabs)/tasks")}
              style={({ pressed }) => [
                styles.tasksButton,
                { backgroundColor: colors.primarySoft },
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="checkbox-outline" color={colors.primaryStrong} size={16} />
              <Text style={[styles.tasksLabel, { color: colors.primaryStrong }]}>Tasks</Text>
            </Pressable>
          )}
          <Pressable
            accessibilityLabel="Open account menu"
            accessibilityRole="button"
            onPress={() => setMenuOpen(true)}
            style={({ pressed }) => [styles.profileButton, pressed && styles.pressed]}
          >
            <Avatar name={user.name} size={40} />
          </Pressable>
        </View>
      </View>

      <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Ionicons color={colors.textMuted} name="search" size={20} />
        <TextInput
          accessibilityLabel="Search chats"
          autoCapitalize="none"
          onChangeText={setQuery}
          placeholder="Search chats"
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          style={[styles.searchInput, { color: colors.text }]}
          value={query}
        />
        {query ? (
          <Pressable accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQuery("")}>
            <Ionicons color={colors.textMuted} name="close-circle" size={20} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.filters}>
        {(["ALL", "UNREAD"] as const).map((value) => {
          const active = filter === value;
          const label = value === "ALL" ? "All" : `Unread${unread ? ` ${unread}` : ""}`;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              onPress={() => setFilter(value)}
              style={[
                styles.filter,
                {
                  backgroundColor: active ? colors.primarySoft : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}
            >
              <Text style={[styles.filterText, { color: active ? colors.primary : colors.textMuted }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {error ? (
        <Pressable onPress={() => void load()} style={[styles.error, { backgroundColor: colors.dangerSoft }]}>
          <Ionicons color={colors.danger} name="alert-circle-outline" size={18} />
          <Text style={[styles.errorText, { color: colors.danger }]}>{error} Tap to retry.</Text>
        </Pressable>
      ) : null}

      <FlatList
        contentContainerStyle={filtered.length ? styles.list : styles.empty}
        data={filtered}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
            refreshing={refreshing}
            tintColor={colors.primary}
          />
        }
        renderItem={({ item }) => {
          const unreadCount = item.unreadCount ?? 0;
          const message = lastMessage(item);
          const pinned = item.labels.some((label) => label.toLowerCase() === "pinned");
          return (
            <Pressable
              accessibilityHint="Opens this WhatsApp conversation"
              accessibilityRole="button"
              onPress={() => router.push(`/conversations/${item.id}`)}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceMuted }]}
            >
              <Avatar name={item.contact.name || item.contact.phoneNumber} size={52} />
              <View style={[styles.rowBody, { borderBottomColor: colors.border }]}>
                <View style={styles.topRow}>
                  <Text numberOfLines={1} style={[styles.name, { color: colors.text }, unreadCount > 0 && styles.unreadName]}>
                    {item.contact.name || item.contact.phoneNumber}
                  </Text>
                  <Text style={[styles.time, { color: unreadCount > 0 ? colors.primary : colors.textMuted }]}>
                    {relativeTime(item.lastMessageAt)}
                  </Text>
                </View>
                <View style={styles.previewRow}>
                  {message?.direction === "OUTBOUND" ? (
                    <Ionicons color={colors.textMuted} name="checkmark-done" size={16} />
                  ) : null}
                  <Text
                    numberOfLines={1}
                    style={[styles.preview, { color: unreadCount > 0 ? colors.text : colors.textMuted }]}
                  >
                    {conversationPreview(message)}
                  </Text>
                  {pinned ? <Ionicons color={colors.textMuted} name="pin" size={15} /> : null}
                  {unreadCount > 0 ? (
                    <View style={[styles.unread, { backgroundColor: colors.primary }]}>
                      <Text style={[styles.unreadText, { color: colors.onPrimary }]}>{unreadCount > 99 ? "99+" : unreadCount}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            {loading ? (
              <ActivityIndicator color={colors.primary} size="small" />
            ) : (
              <View style={[styles.emptyIcon, { backgroundColor: colors.primarySoft }]}>
                <Ionicons color={colors.primary} name={query ? "search-outline" : "chatbubbles-outline"} size={30} />
              </View>
            )}
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {loading ? "Syncing chats…" : query || filter === "UNREAD" ? "No matching chats" : "Your inbox is clear"}
            </Text>
            {!loading ? (
              <Text style={[styles.emptyBody, { color: colors.textMuted }]}>Incoming WhatsApp conversations will appear here.</Text>
            ) : null}
          </View>
        }
        showsVerticalScrollIndicator={false}
      />

      <Modal animationType="fade" onRequestClose={() => setMenuOpen(false)} transparent visible={menuOpen}>
        <Pressable onPress={() => setMenuOpen(false)} style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}>
          <Pressable onPress={(event) => event.stopPropagation()} style={[styles.accountCard, { backgroundColor: colors.elevated }]}>
            <View style={styles.accountIdentity}>
              <Avatar name={user.name} size={52} />
              <View style={styles.accountCopy}>
                <Text style={[styles.accountName, { color: colors.text }]}>{user.name}</Text>
                <Text numberOfLines={1} style={[styles.accountEmail, { color: colors.textMuted }]}>{user.email}</Text>
                <Text style={[styles.accountRole, { color: colors.primary }]}>{user.role.replaceAll("_", " ")}</Text>
              </View>
            </View>
            <View style={[styles.accountDivider, { backgroundColor: colors.border }]} />
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setMenuOpen(false);
                router.push("/(tabs)/notification-settings");
              }}
              style={styles.accountAction}
            >
              <Ionicons color={colors.primary} name="notifications-outline" size={21} />
              <Text style={[styles.accountActionText, { color: colors.text }]}>Notification settings</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={confirmSignOut} style={styles.accountAction}>
              <Ionicons color={colors.danger} name="log-out-outline" size={21} />
              <Text style={[styles.accountActionText, { color: colors.danger }]}>Sign out on this device</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { minHeight: 72, paddingHorizontal: 18, paddingTop: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 11 },
  logo: { width: 39, height: 39, borderRadius: 12 },
  headerCopy: { gap: 1 },
  title: { fontSize: 26, lineHeight: 31, fontWeight: "900", letterSpacing: -0.7 },
  liveRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  liveText: { fontSize: 10, fontWeight: "700" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 9 },
  tasksButton: { minHeight: 44, borderRadius: radius.pill, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 4 },
  tasksLabel: { fontSize: 12, fontWeight: "800" },
  profileButton: { borderRadius: radius.pill },
  pressed: { opacity: 0.72 },
  search: { minHeight: 48, marginHorizontal: 16, marginTop: 8, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 15, flexDirection: "row", alignItems: "center", gap: 9 },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 10 },
  filters: { minHeight: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8 },
  filter: { minHeight: 32, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 14, alignItems: "center", justifyContent: "center" },
  filterText: { fontSize: 12, fontWeight: "800" },
  error: { marginHorizontal: 16, marginBottom: 7, borderRadius: radius.md, padding: 10, flexDirection: "row", alignItems: "center", gap: 8 },
  errorText: { flex: 1, fontSize: 11, fontWeight: "700" },
  list: { paddingBottom: 24 },
  empty: { flexGrow: 1 },
  row: { minHeight: 76, paddingLeft: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  rowBody: { flex: 1, minHeight: 76, paddingRight: 16, borderBottomWidth: StyleSheet.hairlineWidth, justifyContent: "center", gap: 5 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: "700" },
  unreadName: { fontWeight: "900" },
  time: { fontSize: 10, fontWeight: "700" },
  previewRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  preview: { flex: 1, fontSize: 12.5, lineHeight: 17 },
  unread: { minWidth: 21, height: 21, paddingHorizontal: 5, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  unreadText: { color: "#FFFFFF", fontSize: 9, fontWeight: "900" },
  emptyState: { flex: 1, minHeight: 360, paddingHorizontal: 34, alignItems: "center", justifyContent: "center", gap: 10 },
  emptyIcon: { width: 64, height: 64, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 17, fontWeight: "900" },
  emptyBody: { fontSize: 12, lineHeight: 18, textAlign: "center" },
  modalBackdrop: { flex: 1, paddingTop: 82, paddingRight: 16, alignItems: "flex-end" },
  accountCard: { width: 300, borderRadius: radius.lg, padding: 15, ...shadow },
  accountIdentity: { flexDirection: "row", alignItems: "center", gap: 12 },
  accountCopy: { flex: 1 },
  accountName: { fontSize: 15, fontWeight: "900" },
  accountEmail: { fontSize: 11, marginTop: 2 },
  accountRole: { fontSize: 9, fontWeight: "900", letterSpacing: 0.7, marginTop: 6 },
  accountDivider: { height: StyleSheet.hairlineWidth, marginVertical: 13 },
  accountAction: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 10 },
  accountActionText: { fontSize: 13, fontWeight: "800" },
});
