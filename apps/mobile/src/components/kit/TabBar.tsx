// Adapted from ExpoKit's bottom-nav, "floating" look (MIT, see LICENSE-expokit.txt).
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { usePalette } from "../../theme";
import { useReduceMotion } from "./useReduceMotion";

type IconName = ComponentProps<typeof Ionicons>["name"];
export interface TabItem { key: string; label: string; icon: IconName; activeIcon: IconName }

// The edge in the direction of travel leads and the other trails, so the highlight stretches as it moves.
const LEAD = { damping: 31, stiffness: 320, mass: 0.7 };
const TRAIL = { damping: 24, stiffness: 150, mass: 0.9 };
const ROW = 56;

export function TabBar({ items, value, onChange, bottomInset = 0 }: { items: TabItem[]; value: string; onChange: (key: string) => void; bottomInset?: number }) {
  const colors = usePalette();
  const reduce = useReduceMotion();
  const [width, setWidth] = useState(0);
  const [left] = useState(() => new Animated.Value(0));
  const [right] = useState(() => new Animated.Value(0));
  const last = useRef<number | null>(null);
  const index = items.findIndex((item) => item.key === value);
  const slot = width / Math.max(1, items.length);

  useEffect(() => {
    if (!width || index < 0) return;
    const from = index * slot + 4;
    const to = (index + 1) * slot - 4;
    const before = last.current;
    last.current = index;
    if (before === null || reduce) { left.setValue(from); right.setValue(to); return; }
    const forward = index > before;
    const move = Animated.parallel([
      Animated.spring(left, { toValue: from, useNativeDriver: false, ...(forward ? TRAIL : LEAD) }),
      Animated.spring(right, { toValue: to, useNativeDriver: false, ...(forward ? LEAD : TRAIL) }),
    ]);
    move.start();
    return () => move.stop();
  }, [index, width, slot, reduce, left, right]);

  return (
    <View style={{ backgroundColor: colors.background, paddingHorizontal: 16, paddingTop: 6, paddingBottom: Math.max(10, bottomInset) }}>
      <View accessibilityRole="tablist" style={[styles.bar, { backgroundColor: colors.elevated, borderColor: colors.border }]}>
        <View style={styles.row} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
          {width > 0 && index >= 0 && <Animated.View pointerEvents="none" style={[styles.highlight, { left, width: Animated.subtract(right, left), backgroundColor: colors.primarySoft }]} />}
          {items.map((item) => {
            const active = item.key === value;
            return (
              <Pressable
                key={item.key}
                accessibilityRole="tab"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  if (active) return;
                  void Haptics.selectionAsync().catch(() => undefined);
                  onChange(item.key);
                }}
                style={({ pressed }) => [styles.tab, pressed && !reduce && styles.pressed]}
              >
                <Ionicons name={active ? item.activeIcon : item.icon} size={22} color={active ? colors.primaryStrong : colors.textMuted} />
                <Text maxFontSizeMultiplier={1.3} numberOfLines={1} style={[styles.label, { color: active ? colors.primaryStrong : colors.textMuted }]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { width: "100%", maxWidth: 520, alignSelf: "center", borderWidth: 1, borderRadius: 26, padding: 4, boxShadow: "0px 6px 24px rgba(0, 0, 0, 0.10)" },
  row: { flexDirection: "row", height: ROW },
  highlight: { position: "absolute", top: 0, bottom: 0, borderRadius: 21 },
  tab: { flex: 1, minWidth: 48, alignItems: "center", justifyContent: "center", gap: 2 },
  pressed: { transform: [{ scale: 0.94 }] },
  label: { fontSize: 11, fontWeight: "700" },
});
