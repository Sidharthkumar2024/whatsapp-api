import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { usePalette } from "../../theme";
import { useReduceMotion } from "./useReduceMotion";

/** A horizontal bar that grows once to its share, from 0 to 1. */
export function GrowBar({ share }: { share: number }) {
  const colors = usePalette();
  const reduce = useReduceMotion();
  const [grow] = useState(() => new Animated.Value(0));
  const target = Math.min(1, Math.max(0, share));
  useEffect(() => {
    if (reduce) { grow.setValue(target); return; }
    const run = Animated.timing(grow, { toValue: target, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    run.start();
    return () => run.stop();
  }, [grow, reduce, target]);
  return <View style={[styles.track, { backgroundColor: colors.surfaceMuted }]}><Animated.View style={[styles.fill, { backgroundColor: colors.accent, width: grow.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }]} /></View>;
}
const styles = StyleSheet.create({ track: { flex: 1, height: 8, borderRadius: 4, overflow: "hidden" }, fill: { height: 8, borderRadius: 4 } });
