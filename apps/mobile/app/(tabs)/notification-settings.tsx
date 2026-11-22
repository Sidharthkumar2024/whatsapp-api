import { useCallback, useRef, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { AppState, Linking, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Card, IconButton, PageHeader, PrimaryButton, Screen } from "../../src/components/ui";
import { getNotificationPermission, registerThisDevice } from "../../src/lib/push";
import { space, usePalette } from "../../src/theme";

const permissionLabels = {
  allowed: "System alerts on",
  blocked: "Permission needed",
  unavailable: "Unavailable in this build",
  unknown: "Permission status unknown",
} as const;

const registrationMessages = {
  registered: "This device is registered for Inbox alerts.",
  denied: "Allow notifications in your device settings, then set up alerts again.",
  unavailable: "This build cannot register for mobile push notifications.",
  failed: "Device registration failed. Try again.",
  "session-changed": "Your sign-in changed. Open notification settings again.",
} as const;

export default function NotificationSettingsScreen() {
  const router = useRouter();
  const colors = usePalette();
  const [permission, setPermission] = useState<keyof typeof permissionLabels | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const focused = useRef(false);
  const registering = useRef(false);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    const refreshPermission = async () => {
      const result = await getNotificationPermission();
      if (focused.current) setPermission(result);
    };
    void refreshPermission();
    const activity = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshPermission();
    });
    return () => {
      focused.current = false;
      activity.remove();
    };
  }, []));

  async function setupAlerts() {
    if (registering.current) return;
    registering.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const result = await registerThisDevice();
      const nextPermission = await getNotificationPermission();
      if (!focused.current) return;
      setPermission(nextPermission);
      setNotice(result === "registered" && nextPermission === "blocked"
        ? registrationMessages.denied
        : registrationMessages[result]);
    } finally {
      registering.current = false;
      setBusy(false);
    }
  }

  const canConfigure = permission !== null && permission !== "unavailable";

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={["top"]}>
      <Screen>
        <View style={styles.back}>
          <IconButton
            icon="arrow-back"
            label="Back to Inbox"
            onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/inbox")}
          />
        </View>
        <PageHeader title="Notifications" subtitle="Manage Inbox alerts on this phone." />
        <Card style={styles.card}>
          <View style={styles.status}>
            <Text style={[styles.title, { color: colors.text }]}>WhatsApp message alerts</Text>
            <Badge
              label={permission ? permissionLabels[permission] : "Checking permission…"}
              tone={permission === "allowed" ? "success" : permission === "blocked" ? "warning" : "neutral"}
            />
          </View>
          <Text style={[styles.help, { color: colors.textMuted }]}>
            {permission === "unavailable"
              ? "Mobile alerts require a build with push configured. Desktop alerts are managed from the Web Inbox."
              : "Turn alerts on or off in your phone settings. Set up alerts here to register this device with your workspace."}
          </Text>
          {canConfigure ? (
            <>
              <PrimaryButton label="Set up alerts" icon="notifications-outline" busy={busy} onPress={() => void setupAlerts()} />
              <Text
                accessibilityRole="link"
                onPress={() => void Linking.openSettings().catch(() => setNotice("Couldn’t open your device settings."))}
                style={[styles.settingsLink, { color: colors.primaryStrong }]}
              >
                Open device settings
              </Text>
            </>
          ) : null}
          {notice ? <Text accessibilityLiveRegion="polite" style={[styles.help, { color: colors.text }]}>{notice}</Text> : null}
        </Card>
      </Screen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  back: { alignSelf: "flex-start" },
  card: { gap: space.md },
  status: { alignItems: "flex-start", gap: space.sm },
  title: { fontSize: 16, fontWeight: "800" },
  help: { fontSize: 14, lineHeight: 20 },
  settingsLink: { alignSelf: "flex-start", fontSize: 14, fontWeight: "800", paddingVertical: space.sm },
});
