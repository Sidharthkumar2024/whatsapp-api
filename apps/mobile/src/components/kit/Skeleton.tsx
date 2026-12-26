// Adapted from ExpoKit's skeleton, "wave" look (MIT, see LICENSE-expokit.txt).
import { useEffect, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, View, type DimensionValue } from "react-native";
import { usePalette } from "../../theme";
import { useReduceMotion } from "./useReduceMotion";

function Bar({ clock, delay, width, height, round }: { clock: Animated.Value; delay: number; width: DimensionValue; height: number; round?: number }) {
  const colors = usePalette();
  // Each row brightens a little after the one above it.
  const at = Math.min(0.6, delay);
  const opacity = clock.interpolate({ inputRange: [0, at + 0.01, at + 0.15, at + 0.35, 1], outputRange: [0.55, 0.55, 1, 0.55, 0.55] });
  return <Animated.View style={{ width, height, borderRadius: round ?? height / 2, backgroundColor: colors.surfaceMuted, opacity }} />;
}

function useClock() {
  const reduce = useReduceMotion();
  const [clock] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) { clock.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: 1600, easing: Easing.linear, useNativeDriver: Platform.OS !== "web" }));
    loop.start();
    return () => loop.stop();
  }, [clock, reduce]);
  return clock;
}

/** Rows shaped like the chat list, shown while the first chats load. */
export function ChatListSkeleton({ rows = 8, label }: { rows?: number; label: string }) {
  const clock = useClock();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.list}>
      {Array.from({ length: rows }, (_, row) => (
        <View key={row} style={styles.row}>
          <Bar clock={clock} delay={row * 0.07} width={52} height={52} />
          <View style={styles.lines}>
            <Bar clock={clock} delay={row * 0.07} width={row % 2 ? "46%" : "58%"} height={14} />
            <Bar clock={clock} delay={row * 0.07 + 0.03} width={row % 3 ? "82%" : "70%"} height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

const BUBBLES: [side: "flex-start" | "flex-end", width: DimensionValue, height: number][] = [
  ["flex-start", "62%", 46], ["flex-end", "70%", 62], ["flex-start", "44%", 46], ["flex-end", "52%", 46], ["flex-start", "74%", 80], ["flex-end", "38%", 46],
];

/** Shapes like a conversation, shown while its messages load. */
export function ConversationSkeleton({ label }: { label: string }) {
  const clock = useClock();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.chat}>
      {BUBBLES.map(([side, width, height], index) => <View key={index} style={{ alignItems: side }}><Bar clock={clock} delay={index * 0.08} width={width} height={height} round={14} /></View>)}
    </View>
  );
}

const styles = StyleSheet.create({
  chat: { flex: 1, justifyContent: "flex-end", gap: 10, padding: 12 },
  list: { alignSelf: "stretch", paddingHorizontal: 16 },
  row: { minHeight: 76, flexDirection: "row", alignItems: "center", gap: 12 },
  lines: { flex: 1, gap: 9 },
});
