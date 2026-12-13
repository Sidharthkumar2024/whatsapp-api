import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, I18nManager, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeInUp, ReduceMotion } from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";
import { MOBILE_DISPLAY_NAME, PARTNER_APP_BRAND } from "../src/lib/appBrand";
import { PrimaryButton } from "../src/components/ui";
import { useAuth } from "../src/store/auth";
import { radius, space, usePalette } from "../src/theme";

const WELCOME_KEY = "nexadly_inbox_welcome_completed_v3";
const ENTER_SLIDE = FadeInUp.duration(220).reduceMotion(ReduceMotion.System);
const slides = [
  {
    title: `Welcome to ${MOBILE_DISPLAY_NAME}`,
    description: PARTNER_APP_BRAND?.welcomeText ?? "A focused workspace for your customer conversations. Reply, organise and follow up with your team.",
    icon: null,
  },
  {
    title: "Organise your chats",
    description: "Search conversations, catch up on unread replies and keep customer chats in one place.",
    icon: "chatbubbles-outline",
  },
  {
    title: "Stay informed",
    description: "Manage notifications for customer replies. Delivery depends on your device permissions and workspace setup.",
    icon: "notifications-outline",
  },
] as const;

export default function Index() {
  const user = useAuth((state) => state.user);
  return <Welcome destination={user ? "/(tabs)/inbox" : "/login"} />;
}

function Welcome({ destination }: { destination: "/(tabs)/inbox" | "/login" }) {
  const colors = usePalette();
  const [welcome, setWelcome] = useState<"loading" | "ready" | "saving" | "done">("loading");
  const [step, setStep] = useState(0);
  const canNavigate = welcome === "ready";
  const isRTL = I18nManager.isRTL;

  const move = useCallback((direction: 1 | -1) => {
    if (canNavigate) setStep((current) => Math.max(0, Math.min(current + direction, slides.length - 1)));
  }, [canNavigate]);

  const swipe = useMemo(() => Gesture.Pan()
    .enabled(canNavigate)
    .activeOffsetX([-16, 16])
    .failOffsetY([-12, 12])
    .runOnJS(true)
    .onEnd(({ translationX, translationY }, succeeded) => {
      if (!succeeded || Math.abs(translationX) < 44 || Math.abs(translationX) <= Math.abs(translationY)) return;
      const forwards = isRTL ? translationX > 0 : translationX < 0;
      move(forwards ? 1 : -1);
    }), [canNavigate, isRTL, move]);

  useEffect(() => {
    let mounted = true;
    void AsyncStorage.getItem(WELCOME_KEY)
      .catch(() => null)
      .then((completed) => {
        if (mounted) setWelcome(completed === "1" ? "done" : "ready");
      });
    return () => { mounted = false; };
  }, []);

  async function finish() {
    if (welcome !== "ready") return;
    setWelcome("saving");
    try {
      await AsyncStorage.setItem(WELCOME_KEY, "1");
    } catch {
      // A failed preference write should never prevent sign-in.
    } finally {
      setWelcome("done");
    }
  }

  if (welcome === "done") return <Redirect href={destination} />;
  if (welcome === "loading") {
    return (
      <View style={[styles.loading, { backgroundColor: colors.background }]}>
        <ActivityIndicator accessibilityLabel={`Loading ${MOBILE_DISPLAY_NAME}`} color={colors.primary} />
      </View>
    );
  }

  const slide = slides[step];
  const isLast = step === slides.length - 1;
  const saving = welcome === "saving";
  const nextLabel = isLast ? "Get started" : "Next";

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <View style={styles.layout}>
        <View style={styles.top}>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            hitSlop={8}
            onPress={() => void finish()}
            style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
          >
            <Text style={[styles.skipText, { color: colors.primaryStrong }]}>Skip</Text>
          </Pressable>
        </View>

        <GestureDetector gesture={swipe} touchAction="pan-y">
          <View collapsable={false} style={styles.scroll}>
            <ScrollView contentContainerStyle={styles.slide} showsVerticalScrollIndicator={false} style={styles.scroll}>
              <Animated.View entering={ENTER_SLIDE} key={slide.title} style={styles.slideContent}>
                <View accessible={false} style={[styles.visual, { backgroundColor: colors.primarySoft }]}>
                  {slide.icon ? (
                    <Ionicons accessible={false} color={colors.primaryStrong} name={slide.icon} size={64} />
                  ) : (
                    <Image accessible={false} source={require("../assets/icon.png")} style={styles.logo} />
                  )}
                </View>
                <Text accessibilityLiveRegion="polite" accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
                  {slide.title}
                </Text>
                <Text style={[styles.description, { color: colors.textMuted }]}>{slide.description}</Text>
              </Animated.View>
            </ScrollView>
          </View>
        </GestureDetector>

        <View style={styles.bottom}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`Step ${step + 1} of ${slides.length}`}
            accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
            accessibilityState={{ disabled: saving }}
            onAccessibilityAction={({ nativeEvent }) => {
              if (nativeEvent.actionName === "increment") move(1);
              if (nativeEvent.actionName === "decrement") move(-1);
            }}
            style={styles.progress}
          >
            {slides.map(({ title }, index) => (
              <View
                key={title}
                style={[styles.dot, index === step && styles.activeDot, { backgroundColor: index === step ? colors.primaryStrong : colors.border }]}
              />
            ))}
          </View>
          <PrimaryButton
            accessibilityLabel={nextLabel}
            busy={saving}
            icon={isRTL ? "arrow-back" : "arrow-forward"}
            label={nextLabel}
            onPress={isLast ? () => void finish() : () => move(1)}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  layout: { flex: 1, alignSelf: "center", width: "100%", maxWidth: 520, paddingHorizontal: space.xxl },
  top: { alignItems: "flex-end", paddingTop: space.sm },
  skip: { justifyContent: "center", minHeight: 48, paddingHorizontal: space.sm },
  skipText: { fontSize: 15, fontWeight: "700" },
  pressed: { opacity: 0.7 },
  scroll: { flex: 1 },
  slide: { flexGrow: 1, justifyContent: "center", paddingVertical: space.xxl },
  slideContent: { alignItems: "center", gap: space.lg },
  visual: { width: 120, height: 120, alignItems: "center", justifyContent: "center", borderRadius: 32, marginBottom: space.sm },
  logo: { width: 96, height: 96, borderRadius: radius.xl },
  title: { fontSize: 32, lineHeight: 38, fontWeight: "800", letterSpacing: -0.7, textAlign: "center" },
  description: { fontSize: 16, lineHeight: 24, maxWidth: 330, textAlign: "center" },
  bottom: { gap: space.lg, paddingBottom: space.xl, paddingTop: space.sm },
  progress: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: radius.pill },
  activeDot: { width: 22 },
});
