import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useToast } from "../../store/toast";
import { usePalette } from "../../theme";
import { Appear } from "./Appear";

export function ToastHost() {
  const message = useToast((state) => state.message);
  const insets = useSafeAreaInsets();
  const colors = usePalette();
  if (!message) return null;
  return (
    <View pointerEvents="none" style={[styles.host, { top: insets.top + 10 }]}>
      <Appear key={message.id} distance={-14}>
        <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={[styles.toast, { backgroundColor: colors.elevated, borderColor: colors.border }]}>
          <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
          <Text style={[styles.text, { color: colors.text }]}>{message.text}</Text>
        </View>
      </Appear>
    </View>
  );
}
const styles = StyleSheet.create({
  host: { position: "absolute", left: 16, right: 16, zIndex: 90, alignItems: "center" },
  toast: { maxWidth: 480, minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 10, boxShadow: "0px 6px 24px rgba(0, 0, 0, 0.14)" },
  text: { flexShrink: 1, fontSize: 14, fontWeight: "700" },
});
