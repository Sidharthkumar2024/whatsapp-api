import { useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, IconButton, PageHeader, Screen } from "../../src/components/ui";
import { API_BASE, authSession, type AuthUser } from "../../src/lib/api";
import { PARTNER_APP_BRAND } from "../../src/lib/appBrand";
import { mobileWorkspaceDestinations, resolveWorkspaceOrigin } from "../../src/lib/workspaceWebLinks";
import { useAuth } from "../../src/store/auth";
import { space, usePalette } from "../../src/theme";

export default function WorkspaceScreen() {
  const user = useAuth(state => state.user);
  return user ? <AccountWorkspace key={JSON.stringify([user.tenantId, user.id])} user={user} /> : null;
}

function AccountWorkspace({ user }: { user: AuthUser }) {
  const colors = usePalette();
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const origin = resolveWorkspaceOrigin(API_BASE, __DEV__, PARTNER_APP_BRAND?.portalOrigin, process.env.EXPO_PUBLIC_WEB_URL);
  const links = mobileWorkspaceDestinations(user.role, origin);
  async function open(url: string) {
    const generation = authSession.generation();
    const current = () => generation === authSession.generation() && useAuth.getState().user?.id === user.id && useAuth.getState().user?.tenantId === user.tenantId;
    if (!current()) return;
    setNotice(null);
    try { await Linking.openURL(url); }
    catch { if (current()) setNotice("Could not open the browser. Try again or open your workspace on another device."); }
  }
  return <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={["top"]}>
    <Screen>
      <View style={styles.back}><IconButton icon="arrow-back" label="Back to Inbox" onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/inbox")} /></View>
      <PageHeader title="Web workspace & help" subtitle="Advanced management tools open in your browser." />
      <Card><Text style={[styles.title, { color: colors.text }]}>A separate browser sign-in</Text><Text style={[styles.body, { color: colors.textMuted }]}>These are web tools, not native editors. Sign in separately and check the workspace shown in your browser. Access and provider readiness are checked there. Your app session and tokens are never added to these links.</Text></Card>
      {notice && <Text accessibilityRole="alert" style={[styles.body, { color: colors.danger }]}>{notice}</Text>}
      {links.map(link => <Pressable key={link.path} accessibilityRole="link" accessibilityLabel={`Open ${link.title} in browser`} onPress={() => void open(link.url)} style={({ pressed }) => [styles.link, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.75 : 1 }]}>
        <Ionicons name={link.icon} color={colors.primaryStrong} size={24} /><View style={styles.copy}><Text style={[styles.title, { color: colors.text }]}>{link.title}</Text><Text style={[styles.body, { color: colors.textMuted }]}>{link.description}</Text></View><Ionicons name="open-outline" color={colors.textMuted} size={18} />
      </Pressable>)}
    </Screen>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  safe: { flex: 1 }, back: { alignSelf: "flex-start" }, copy: { flex: 1, minWidth: 0, gap: space.xs },
  link: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, minHeight: 84, borderRadius: 16, borderWidth: 1 },
  title: { fontSize: 16, fontWeight: "700" }, body: { fontSize: 14, lineHeight: 21 },
});
