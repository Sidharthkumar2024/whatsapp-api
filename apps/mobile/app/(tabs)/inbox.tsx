import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Avatar, SurfaceSheen } from "../../src/components/ui";
import { canViewAssignedAgentTasks } from "../../src/lib/agentTasks";
import { api, ApiClientError, authSession, type AuthUser } from "../../src/lib/api";
import { availableInboxChannels, visibleInboxChannels, channelInfo, enabledInboxRows, inboxEndpoint, parseChannelAvailability, type ChannelAvailability, type InboxChannelFilter } from "../../src/lib/inboxChannels";
import { createChannelRequestGuard } from "../../src/lib/channelRequestGuard";
import { conversationPreview } from "../../src/lib/chatFormat";
import { subscribe } from "../../src/lib/socket";
import { useAuth } from "../../src/store/auth";
import { radius, shadow, usePalette } from "../../src/theme";

interface Conversation {
  id: string;
  channel?: string;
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
  const user = useAuth((state) => state.user);
  return user ? <AccountInbox key={JSON.stringify([user.tenantId, user.id])} user={user} /> : null;
}

function AccountInbox({ user }: { user: AuthUser }) {
  const colors = usePalette();
  const router = useRouter();
  const signOut = useAuth((state) => state.signOut);
  const [items, setItems] = useState<Conversation[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const listRevision = useRef(0);
  const pageRequest = useRef<symbol | null>(null);
  const [query, setQuery] = useState("");
  const [serverQuery, setServerQuery] = useState("");
  const [filter, setFilter] = useState<InboxFilter>("ALL");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [channelMenu, setChannelMenu] = useState(false);
  const [channel, setChannel] = useState<InboxChannelFilter>("ALL");
  const [availability, setAvailability] = useState<ChannelAvailability | null>(null);
  const requests = useRef(createChannelRequestGuard(() => {
    const current = useAuth.getState().user;
    return current ? JSON.stringify([authSession.generation(), current.tenantId, current.id]) : null;
  }));
  const available = availableInboxChannels(availability);
  const visible = visibleInboxChannels(availability, channel);
  const searchPending = query.trim().slice(0, 200) !== serverQuery;
  useEffect(() => {
    const timer = setTimeout(() => setServerQuery(query.trim().slice(0, 200)), query.trim() ? 300 : 0);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    const current = requests.current.start();
    if (!current()) return;
    listRevision.current += 1; pageRequest.current = null;
    setError(null); setPageError(null); setLoadingMore(false); setNextCursor(null);
    try {
      const readiness = parseChannelAvailability(await api.get<unknown>("/api/v1/channel-availability"));
      if (!current()) return;
      if (!readiness) throw new ApiClientError("CHANNELS_UNAVAILABLE", 503, "Channel availability could not be verified. Try again.");
      const permitted = availableInboxChannels(readiness);
      setAvailability(readiness);
      if (channel !== "ALL" && !permitted.some(item => item.key === channel)) { setItems([]); setChannel("ALL"); return; }
      if (!permitted.length) { setItems([]); return; }
      const page = await api.getPage<Conversation>(inboxEndpoint(channel, user.role, { search: serverQuery, unread: filter === "UNREAD" }));
      if (!current()) return;
      setNextCursor(page.nextCursor);
      setItems(enabledInboxRows(page.data, readiness, channel));
    } catch (caught) {
      if (current()) { setError(errorMessage(caught)); setItems([]); setAvailability(null); setChannelMenu(false); }
    } finally {
      if (current()) { setLoading(false); setRefreshing(false); }
    }
  }, [channel, filter, serverQuery, user.role]);

  useFocusEffect(useCallback(() => {
    requests.current.focus(); setItems([]); setNextCursor(null); setAvailability(null); setChannelMenu(false); setLoading(true); void load();
    const refresh = () => void load();
    const unsubscribeReceived = subscribe("message:received", refresh);
    const unsubscribeSent = subscribe("message:sent", refresh);
    const unsubscribeUpdated = subscribe("conversation:updated", refresh);
    return () => {
      unsubscribeReceived();
      unsubscribeSent();
      unsubscribeUpdated();
      requests.current.blur();
    };
  }, [load]));

  async function loadMore() {
    if (!nextCursor || pageRequest.current || loading || refreshing || searchPending || !availability) return;
    const current = requests.current.capture();
    const revision = listRevision.current;
    const cursor = nextCursor;
    const request = Symbol("inbox-page"); pageRequest.current = request;
    const stillHere = () => current() && listRevision.current === revision && pageRequest.current === request;
    if (!stillHere()) return;
    setLoadingMore(true); setPageError(null);
    try {
      const page = await api.getPage<Conversation>(inboxEndpoint(channel, user.role, { search: serverQuery, unread: filter === "UNREAD", cursor }));
      if (!stillHere()) return;
      if (page.nextCursor === cursor) throw new ApiClientError("INVALID_PAGE", 502, "The next chat page did not advance. Refresh before trying again.");
      const rows = enabledInboxRows(page.data, availability, channel);
      setItems(previous => {
        const seen = new Set(previous.map(item => item.id));
        return [...previous, ...rows.filter(item => { if (seen.has(item.id)) return false; seen.add(item.id); return true; })];
      });
      setNextCursor(page.nextCursor);
    } catch (caught) { if (stillHere()) setPageError(errorMessage(caught)); }
    finally { if (stillHere()) { pageRequest.current = null; setLoadingMore(false); } }
  }

  const filtered = useMemo(() => {
    if (searchPending) return [];
    return filter === "UNREAD" ? items.filter(item => (item.unreadCount ?? 0) > 0) : items;
  }, [filter, items, searchPending]);

  const unread = items.filter(item => (item.unreadCount ?? 0) > 0).length;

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
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <SurfaceSheen rounded={0} />
        <View style={styles.brandRow}>
          <Image source={require("../../assets/icon.png")} style={styles.logo} />
          <View style={styles.headerCopy}>
            <Text style={[styles.title, { color: colors.text }]}>Chats</Text>
            <Text style={[styles.subtitle, { color: colors.textMuted }]}>Customer conversations</Text>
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
          maxLength={200}
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
          style={[styles.searchInput, { color: colors.text }]}
          value={query}
        />
        {query ? (
          <Pressable accessibilityLabel="Clear search" accessibilityRole="button" style={styles.clearSearch} hitSlop={8} onPress={() => setQuery("")}>
            <Ionicons color={colors.textMuted} name="close-circle" size={20} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.filters}>
        <Pressable accessibilityRole="button" accessibilityLabel="Choose Inbox channel" accessibilityState={{ expanded: channelMenu, disabled: !visible.length }} disabled={!visible.length} onPress={() => setChannelMenu(true)} style={[styles.filter, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: "row", gap: 6 }]}>
          <Text style={[styles.filterText, { color: colors.text }]}>{channel === "ALL" ? "All channels" : channelInfo(channel)?.label}</Text><Ionicons name="chevron-down" color={colors.textMuted} size={14} />
        </Pressable>
        {(["ALL", "UNREAD"] as const).map((value) => {
          const active = filter === value;
          const label = value === "ALL" ? "All" : `Unread${unread ? ` ${unread}` : ""}`;
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={value === "ALL" ? "Show all chats" : "Show unread chats"}
              accessibilityState={{ selected: active }}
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
      {!loading && !searchPending && !error && <Text style={{ color: colors.textMuted, fontSize: 12, paddingHorizontal: 16, paddingBottom: 6 }}>Loaded {filtered.length} chats{nextCursor ? " · More chats available below." : ". Unread count covers this loaded list."}</Text>}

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
        ListFooterComponent={!loading && !searchPending && !error && (nextCursor || pageError) ? <View style={{ padding: 16, gap: 8 }}>
          {pageError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{pageError}</Text> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={pageError ? "Retry loading more chats" : "Load more chats"} disabled={loadingMore} onPress={() => void loadMore()} style={{ padding: 12, alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 10 }}>
            {loadingMore ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.primaryStrong }}>{pageError ? "Retry loading more chats" : "Load more chats"}</Text>}
          </Pressable>
        </View> : null}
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
              accessibilityHint={`Opens this ${channelInfo(item.channel)?.label ?? "customer"} conversation`}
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
                  <Ionicons name={channelInfo(item.channel)?.icon ?? "chatbubble-outline"} color={colors.textMuted} size={15} />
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
            {loading || searchPending ? (
              <ActivityIndicator color={colors.primary} size="small" />
            ) : (
              <View style={[styles.emptyIcon, { backgroundColor: colors.primarySoft }]}>
                <Ionicons color={colors.primary} name={query ? "search-outline" : "chatbubbles-outline"} size={30} />
              </View>
            )}
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {error ? "Chats could not load" : loading || searchPending ? searchPending ? "Searching chats…" : "Syncing chats…" : nextCursor ? "More chats are available" : query || filter === "UNREAD" ? "No matching chats" : "Your inbox is clear"}
            </Text>
            {!loading && !searchPending && !error ? (
              <Text style={[styles.emptyBody, { color: colors.textMuted }]}>{availability && !available.length ? "Channels are disabled for this account. Contact your administrator." : "Incoming conversations from enabled channels will appear here."}</Text>
            ) : null}
          </View>
        }
        showsVerticalScrollIndicator={false}
      />

      <Modal animationType="fade" onRequestClose={() => setChannelMenu(false)} transparent visible={channelMenu}>
        <Pressable accessibilityLabel="Close channel picker" onPress={() => setChannelMenu(false)} style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}><Pressable onPress={event => event.stopPropagation()} accessibilityViewIsModal style={[styles.accountCard, { backgroundColor: colors.elevated }]}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
          <Text accessibilityRole="header" style={[styles.accountName, { color: colors.text }]}>Inbox channel</Text>
          {[{ key: "ALL" as const, label: "All channels", icon: "chatbubbles-outline" as const }, ...visible].map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityState={{ selected: channel === item.key }} onPress={() => { setChannelMenu(false); setChannel(item.key); }} style={styles.accountAction}><Ionicons name={item.icon} color={colors.primaryStrong} size={21} /><Text style={[styles.accountActionText, { color: colors.text }]}>{item.label}</Text>{channel === item.key && <Ionicons name="checkmark" color={colors.primaryStrong} size={20} />}</Pressable>)}
          </ScrollView>
        </Pressable></Pressable>
      </Modal>
      <Modal animationType="fade" onRequestClose={() => setMenuOpen(false)} transparent visible={menuOpen}>
        <Pressable onPress={() => setMenuOpen(false)} style={[styles.modalBackdrop, { backgroundColor: colors.overlay }]}>
          <Pressable onPress={(event) => event.stopPropagation()} accessibilityViewIsModal style={[styles.accountCard, { backgroundColor: colors.elevated }]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator>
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
            <Pressable accessibilityRole="button" accessibilityLabel="Open web workspace and help" onPress={() => { setMenuOpen(false); router.push("/(tabs)/workspace"); }} style={styles.accountAction}>
              <Ionicons color={colors.primary} name="grid-outline" size={21} />
              <Text style={[styles.accountActionText, { color: colors.text }]}>Web workspace & help</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open WhatsApp Calling availability" onPress={() => { setMenuOpen(false); router.push("/(tabs)/whatsapp-calling"); }} style={styles.accountAction}>
              <Ionicons color={colors.primary} name="call-outline" size={21} />
              <Text style={[styles.accountActionText, { color: colors.text }]}>WhatsApp Calling · Beta</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Open privacy and account deletion" onPress={() => { setMenuOpen(false); router.push("/(tabs)/account-data"); }} style={styles.accountAction}>
              <Ionicons color={colors.primary} name="shield-checkmark-outline" size={21} />
              <Text style={[styles.accountActionText, { color: colors.text }]}>Privacy & account deletion</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={confirmSignOut} style={styles.accountAction}>
              <Ionicons color={colors.danger} name="log-out-outline" size={21} />
              <Text style={[styles.accountActionText, { color: colors.danger }]}>Sign out on this device</Text>
            </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 72, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brandRow: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: "rgba(255, 255, 255, 0.22)" },
  headerCopy: { flex: 1, gap: 2 },
  title: { fontSize: 24, lineHeight: 29, fontWeight: "800", letterSpacing: -0.4 },
  subtitle: { fontSize: 12, lineHeight: 16 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  tasksButton: { minHeight: 48, borderRadius: radius.pill, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 4 },
  tasksLabel: { fontSize: 12, fontWeight: "800" },
  profileButton: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: radius.pill },
  pressed: { opacity: 0.72 },
  search: { minHeight: 48, marginHorizontal: 16, marginTop: 8, borderWidth: 1, borderRadius: radius.pill, paddingLeft: 14, paddingRight: 4, flexDirection: "row", alignItems: "center", gap: 9 },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 10 },
  clearSearch: { width: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  filters: { minHeight: 64, paddingHorizontal: 16, paddingVertical: 8, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  filter: { minHeight: 48, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 14, alignItems: "center", justifyContent: "center" },
  filterText: { fontSize: 13, fontWeight: "700" },
  error: { marginHorizontal: 16, marginBottom: 7, borderRadius: radius.md, padding: 10, flexDirection: "row", alignItems: "center", gap: 8 },
  errorText: { flex: 1, fontSize: 11, fontWeight: "700" },
  list: { paddingBottom: 24 },
  empty: { flexGrow: 1 },
  row: { minHeight: 76, paddingLeft: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  rowBody: { flex: 1, minHeight: 76, paddingRight: 16, borderBottomWidth: StyleSheet.hairlineWidth, justifyContent: "center", gap: 5 },
  topRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { flex: 1, fontSize: 15, fontWeight: "700" },
  unreadName: { fontWeight: "900" },
  time: { fontSize: 12, fontWeight: "700" },
  previewRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  preview: { flex: 1, fontSize: 14, lineHeight: 20 },
  unread: { minWidth: 24, minHeight: 24, paddingHorizontal: 6, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  unreadText: { fontSize: 11, fontWeight: "800" },
  emptyState: { flex: 1, minHeight: 360, paddingHorizontal: 34, alignItems: "center", justifyContent: "center", gap: 10 },
  emptyIcon: { width: 64, height: 64, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 17, fontWeight: "900" },
  emptyBody: { fontSize: 14, lineHeight: 21, textAlign: "center" },
  modalBackdrop: { flex: 1, padding: 20, alignItems: "center", justifyContent: "center" },
  accountCard: { width: "100%", maxWidth: 360, maxHeight: "85%", borderRadius: radius.lg, padding: 16, ...shadow },
  accountIdentity: { flexDirection: "row", alignItems: "center", gap: 12 },
  accountCopy: { flex: 1 },
  accountName: { fontSize: 15, fontWeight: "900" },
  accountEmail: { fontSize: 13, marginTop: 2 },
  accountRole: { fontSize: 11, fontWeight: "900", letterSpacing: 0.7, marginTop: 6 },
  accountDivider: { height: StyleSheet.hairlineWidth, marginVertical: 13 },
  accountAction: { minHeight: 48, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  accountActionText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "700" },
});
