import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, Platform, type StyleProp, type ViewStyle } from "react-native";
import { useReduceMotion } from "./useReduceMotion";

/** Fades and lifts its content into place once. With `active` false it is simply there. */
export function Appear({ children, active = true, distance = 10, delay = 0, style }: { children: ReactNode; active?: boolean; distance?: number; delay?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReduceMotion();
  const [progress] = useState(() => new Animated.Value(active ? 0 : 1));
  useEffect(() => {
    if (reduce) { progress.setValue(1); return; }
    const run = Animated.timing(progress, { toValue: 1, duration: 220, delay, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== "web" });
    run.start();
    return () => run.stop();
  }, [delay, progress, reduce]);
  return <Animated.View style={[style, { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>{children}</Animated.View>;
}
