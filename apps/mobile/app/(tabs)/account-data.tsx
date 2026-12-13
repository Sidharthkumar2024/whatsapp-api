import { useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, IconButton, PageHeader, Screen } from "../../src/components/ui";
import { API_BASE, authSession, type AuthUser } from "../../src/lib/api";
import { PARTNER_APP_BRAND } from "../../src/lib/appBrand";
import { resolveWorkspaceOrigin } from "../../src/lib/workspaceWebLinks";
import { useAuth } from "../../src/store/auth";
import { space, usePalette } from "../../src/theme";

const resources = [
  { path: "/privacy-policy", title: "Privacy policy", description: "How account and conversation data is used.", icon: "shield-checkmark-outline" },
  { path: "/data-deletion", title: "Request account and data deletion", description: "Open the request instructions in your browser.", icon: "trash-outline" },
] as const;

export default function AccountDataScreen() {
  const user = useAuth(state => state.user);
  return user ? <AccountData key={JSON.stringify([user.tenantId, user.id])} user={user} /> : null;
}

function AccountData({ user }: { user: AuthUser }) {
  const colors = usePalette();
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const origin = resolveWorkspaceOrigin(API_BASE, __DEV__, PARTNER_APP_BRAND?.portalOrigin, process.env.EXPO_PUBLIC_WEB_URL);
  async function open(path: typeof resources[number]["path"]) {
    const generation = authSession.generation();
    const current = () => generation === authSession.generation() && useAuth.getState().user?.id === user.id && useAuth.getState().user?.tenantId === user.tenantId;
    if (!current()) return;
    setNotice(null);
    try { await Linking.openURL(new URL(path, origin).href); }
    catch { if (current()) setNotice("Could not open the browser. Please try again."); }
  }
  return <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={["top"]}>
    <Screen>
      <View style={styles.back}><IconButton icon="arrow-back" label="Back to Inbox" onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/inbox")} /></View>
      <PageHeader title="Privacy & account data" subtitle="Review your privacy policy or request deletion." />
      <Card><Text style={[styles.body, { color: colors.textMuted }]}>The deletion page explains how to request account and data deletion, identity checks and records that may need to be retained. Opening it does not delete anything. Uninstalling the app or signing out only removes access on this device.</Text></Card>
      {notice && <Text accessibilityRole="alert" style={[styles.body, { color: colors.danger }]}>{notice}</Text>}
      {resources.map(resource => <Pressable key={resource.path} accessibilityRole="link" accessibilityLabel={`Open ${resource.title} in browser`} onPress={() => void open(resource.path)} style={({ pressed }) => [styles.link, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.75 : 1 }]}>
        <Ionicons name={resource.icon} color={colors.primaryStrong} size={24} /><View style={styles.copy}><Text style={[styles.title, { color: colors.text }]}>{resource.title}</Text><Text style={[styles.body, { color: colors.textMuted }]}>{resource.description}</Text></View><Ionicons name="open-outline" color={colors.textMuted} size={18} />
      </Pressable>)}
    </Screen>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 }, back: { alignSelf: "flex-start" }, copy: { flex: 1, minWidth: 0, gap: space.xs },
  link: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, minHeight: 84, borderRadius: 16, borderWidth: 1 },
  title: { fontSize: 16, fontWeight: "700" }, body: { fontSize: 14, lineHeight: 21 },
});
