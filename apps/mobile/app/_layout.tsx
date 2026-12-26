import { useEffect } from "react";
import { Ionicons } from "@expo/vector-icons";
import NetInfo from "@react-native-community/netinfo";
import { Stack, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { configureConnectivity } from "../src/lib/connectivity";
import { flushQueuedMessages } from "../src/lib/outbox";
import { isOutboxAccountCurrent, sendOutboxText } from "../src/lib/outboxTransport";
import { registerThisDevice, requestFirstAndroidNotificationPermission, wirePushHandlers } from "../src/lib/push";
import { useAuth } from "../src/store/auth";
import { useNotification } from "../src/store/notification";
import { radius, shadow, usePalette } from "../src/theme";
import { ToastHost } from "../src/components/kit/Toast";
import { ForegroundCalling } from "../src/components/ForegroundCalling";

void SplashScreen.preventAutoHideAsync();
configureConnectivity();

function ForegroundNotification() {
  const colors = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const notice = useNotification((state) => state.notice);
  const clear = useNotification((state) => state.clear);
  if (!notice) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        const id = notice.conversationId;
        clear();
        if (id) router.push(`/conversations/${id}`);
      }}
      style={[
        styles.notice,
        {
          top: insets.top + 8,
          backgroundColor: colors.elevated,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={[styles.noticeIcon, { backgroundColor: colors.primarySoft }]}>
        <Ionicons color={colors.primary} name="logo-whatsapp" size={20} />
      </View>
      <View style={styles.noticeCopy}>
        <Text numberOfLines={1} style={[styles.noticeTitle, { color: colors.text }]}>
          {notice.title}
        </Text>
        <Text numberOfLines={2} style={[styles.noticeBody, { color: colors.textMuted }]}>
          {notice.body}
        </Text>
      </View>
      <Pressable accessibilityLabel="Dismiss notification" hitSlop={10} onPress={clear}>
        <Ionicons color={colors.textMuted} name="close" size={20} />
      </Pressable>
    </Pressable>
  );
}

function Navigation() {
  const colors = usePalette();
  const router = useRouter();
  const hydrating = useAuth((state) => state.hydrating);
  const hydrate = useAuth((state) => state.hydrate);
  const user = useAuth((state) => state.user);
  const signingIn = useAuth((state) => state.signingIn);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrating) void SplashScreen.hideAsync();
  }, [hydrating]);

  useEffect(() => {
    if (hydrating) return;
    if (Platform.OS !== "android" || Number(Platform.Version) < 33) {
      if (user) void registerThisDevice();
      return;
    }

    let cancelled = false;
    let checking = false;
    let complete = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedulePermissionCheck = () => {
      if (cancelled || checking || complete || timer !== undefined || AppState.currentState !== "active") return;
      // Give the splash transition time to show the Welcome screen first.
      timer = setTimeout(() => {
        timer = undefined;
        checking = true;
        void requestFirstAndroidNotificationPermission().then((result) => {
          checking = false;
          if (cancelled) return;
          if (result === "deferred") {
            schedulePermissionCheck();
            return;
          }
          complete = true;
          if (user && useAuth.getState().user === user) void registerThisDevice({ allowAndroidPrompt: false });
        });
      }, 400);
    };

    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") schedulePermissionCheck();
      else if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    });
    schedulePermissionCheck();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      listener.remove();
    };
  }, [hydrating, user]);

  useEffect(() => {
    const tenantId = user?.tenantId;
    const userId = user?.id;
    if (!tenantId || !userId || hydrating || signingIn) return;
    const account = { tenantId, userId };
    return NetInfo.addEventListener((state) => {
      if (!state.isConnected || state.isInternetReachable === false) return;
      void flushQueuedMessages({ ...account, isCurrent: () => isOutboxAccountCurrent(account), send: sendOutboxText })
        .catch(() => undefined); // Local drafts remain available for explicit review.
    });
  }, [user?.tenantId, user?.id, hydrating, signingIn]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    let cleanup: (() => void) | undefined;
    void wirePushHandlers(router, controller.signal)
      .then((unsubscribe) => {
        if (controller.signal.aborted) unsubscribe();
        else cleanup = unsubscribe;
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      cleanup?.();
      useNotification.getState().clear();
    };
  }, [router, user]);

  if (hydrating) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.background }]}>
        <View style={[styles.loadingMark, { backgroundColor: colors.primarySoft }]}>
          <Ionicons color={colors.primary} name="sparkles" size={28} />
        </View>
        <ActivityIndicator color={colors.primary} size="small" />
        <Text style={[styles.loadingText, { color: colors.textMuted }]}>Preparing your workspace…</Text>
      </View>
    );
  }

  return (
    <>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.background },
          headerBackButtonDisplayMode: "minimal",
          headerShadowVisible: false,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerTitleStyle: { color: colors.text, fontWeight: "800" },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: "fade" }} />
        <Stack.Screen name="conversations" options={{ headerShown: false, animation: "slide_from_right" }} />
      </Stack>
      <ForegroundNotification />
      <ToastHost />
      <ForegroundCalling />
    </>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.flex}>
      <SafeAreaProvider>
        <Navigation />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 13 },
  loadingMark: { width: 58, height: 58, borderRadius: 19, alignItems: "center", justifyContent: "center", marginBottom: 3 },
  loadingText: { fontSize: 13, fontWeight: "600" },
  notice: { position: "absolute", zIndex: 100, left: 12, right: 12, borderWidth: 1, borderRadius: radius.lg, padding: 12, flexDirection: "row", alignItems: "center", gap: 11, ...shadow },
  noticeIcon: { width: 40, height: 40, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  noticeCopy: { flex: 1 },
  noticeTitle: { fontSize: 13, fontWeight: "800" },
  noticeBody: { fontSize: 12, lineHeight: 16, marginTop: 1 },
});
