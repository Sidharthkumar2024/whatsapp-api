import { useState, type ComponentProps } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Alert, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Card, PageHeader, Screen } from "../../src/components/ui";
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
  const signOut = useAuth(state => state.signOut);
  const settings: { label: string; icon: ComponentProps<typeof Ionicons>["name"]; danger?: boolean; onPress: () => void }[] = [
    { label: "Notification settings", icon: "notifications-outline", onPress: () => router.push("/(tabs)/notification-settings") },
    { label: "Privacy & account deletion", icon: "shield-checkmark-outline", onPress: () => router.push("/(tabs)/account-data") },
    { label: "Sign out on this device", icon: "log-out-outline", danger: true, onPress: () => Alert.alert("Sign out?", "This device will stop receiving workspace notifications.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => void signOut().then(() => router.replace("/login")) },
    ]) },
  ];
  async function open(url: string) {
    const generation = authSession.generation();
    const current = () => generation === authSession.generation() && useAuth.getState().user?.id === user.id && useAuth.getState().user?.tenantId === user.tenantId;
    if (!current()) return;
    setNotice(null);
    try { await Linking.openURL(url); }
    catch { if (current()) setNotice("Could not open the browser. Try again or open your workspace on another device."); }
  }
  return <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={["top"]}>
    <Screen edges={["left", "right"]}>
      <PageHeader title="More" subtitle="Settings for this phone, and tools that open in your browser." />
      <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {settings.map((item, index) => <Pressable key={item.label} accessibilityRole="button" onPress={item.onPress} style={({ pressed }) => [styles.setting, { borderTopColor: colors.border }, index === 0 && styles.firstSetting, { opacity: pressed ? 0.7 : 1 }]}>
          <Ionicons name={item.icon} color={item.danger ? colors.danger : colors.primaryStrong} size={22} /><Text style={[styles.settingText, { color: item.danger ? colors.danger : colors.text }]}>{item.label}</Text>{!item.danger && <Ionicons name="chevron-forward" color={colors.textMuted} size={18} />}
        </Pressable>)}
      </View>
      <Card><Text style={[styles.title, { color: colors.text }]}>A separate browser sign-in</Text><Text style={[styles.body, { color: colors.textMuted }]}>These are web tools, not native editors. Sign in separately and check the workspace shown in your browser. Access and provider readiness are checked there. Your app session and tokens are never added to these links.</Text></Card>
      {notice && <Text accessibilityRole="alert" style={[styles.body, { color: colors.danger }]}>{notice}</Text>}
      {links.map(link => <Pressable key={link.path} accessibilityRole="link" accessibilityLabel={`Open ${link.title} in browser`} onPress={() => void open(link.url)} style={({ pressed }) => [styles.link, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.75 : 1 }]}>
        <Ionicons name={link.icon} color={colors.primaryStrong} size={24} /><View style={styles.copy}><Text style={[styles.title, { color: colors.text }]}>{link.title}</Text><Text style={[styles.body, { color: colors.textMuted }]}>{link.description}</Text></View><Ionicons name="open-outline" color={colors.textMuted} size={18} />
      </Pressable>)}
    </Screen>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  safe: { flex: 1 }, group: { borderWidth: 1, borderRadius: 16, overflow: "hidden" }, setting: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingHorizontal: space.md, borderTopWidth: StyleSheet.hairlineWidth }, firstSetting: { borderTopWidth: 0 }, settingText: { flex: 1, fontSize: 15, fontWeight: "700" },
  copy: { flex: 1, minWidth: 0, gap: space.xs },
  link: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, minHeight: 84, borderRadius: 16, borderWidth: 1 },
  title: { fontSize: 16, fontWeight: "700" }, body: { fontSize: 14, lineHeight: 21 },
});
