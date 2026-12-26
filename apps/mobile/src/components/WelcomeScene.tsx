import { Ionicons } from "@expo/vector-icons";
import { Image, StyleSheet, Text, View } from "react-native";
import { usePalette } from "../theme";
import { Appear } from "./kit/Appear";

/** Small sample pictures of the app for the welcome steps. They are decoration, so screen readers skip them. */
export function WelcomeScene({ step }: { step: number }) {
  const colors = usePalette();
  const card = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }];
  const initials = (text: string) => <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}><Text style={[styles.avatarText, { color: colors.primaryStrong }]}>{text}</Text></View>;
  return (
    <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.stage, { backgroundColor: colors.primarySoft }]}>
      {step === 0 && <>
        <Image source={require("../../assets/icon.png")} style={styles.logo} />
        <Appear delay={150} style={[styles.bubble, styles.left, { backgroundColor: colors.bubbleInbound }]}><Text style={[styles.text, { color: colors.text }]}>Is the blue kurta in stock?</Text></Appear>
        <Appear delay={420} style={[styles.bubble, styles.right, { backgroundColor: colors.primaryStrong }]}><Text style={[styles.text, { color: colors.onPrimary }]}>Yes, size M is ready to ship.</Text></Appear>
      </>}
      {step === 1 && [["AS", "Asha", "Can you deliver today?", "2"], ["RK", "Ravi", "Payment done", ""], ["MK", "Meera", "Thank you!", ""]].map(([mark, name, line, unread], index) => (
        <Appear key={name} delay={120 + index * 130} style={[card, styles.row]}>
          {initials(mark)}
          <View style={styles.copy}><Text style={[styles.name, { color: colors.text }]}>{name}</Text><Text style={[styles.small, { color: colors.textMuted }]}>{line}</Text></View>
          {unread ? <View style={[styles.badge, { backgroundColor: colors.primaryStrong }]}><Text style={[styles.badgeText, { color: colors.onPrimary }]}>{unread}</Text></View> : null}
        </Appear>
      ))}
      {step === 2 && <>
        <Appear delay={120} style={[card, styles.row]}>
          <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}><Ionicons name="notifications" size={20} color={colors.primaryStrong} /></View>
          <View style={styles.copy}><Text style={[styles.name, { color: colors.text }]}>New reply from Asha</Text><Text style={[styles.small, { color: colors.textMuted }]}>Can you deliver today?</Text></View>
        </Appear>
        <Appear delay={330} style={[card, styles.row]}>
          <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}><Ionicons name="sparkles" size={20} color={colors.primaryStrong} /></View>
          <View style={styles.copy}><Text style={[styles.name, { color: colors.text }]}>Vani</Text><Text style={[styles.small, { color: colors.textMuted }]}>3 chats are waiting for a reply</Text></View>
        </Appear>
      </>}
    </View>
  );
}
const styles = StyleSheet.create({
  stage: { width: "100%", maxWidth: 400, height: 260, borderRadius: 32, padding: 20, gap: 10, justifyContent: "center", overflow: "hidden" },
  logo: { width: 68, height: 68, borderRadius: 20, alignSelf: "center", marginBottom: 8 },
  bubble: { maxWidth: "82%", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 }, left: { alignSelf: "flex-start", borderBottomLeftRadius: 5 }, right: { alignSelf: "flex-end", borderBottomRightRadius: 5 },
  text: { fontSize: 14, lineHeight: 20, fontWeight: "600" }, card: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 10 }, row: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" }, avatarText: { fontSize: 13, fontWeight: "800" },
  copy: { flex: 1, gap: 2 }, name: { fontSize: 14, fontWeight: "800" }, small: { fontSize: 13 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" }, badgeText: { fontSize: 12, fontWeight: "800" },
});
