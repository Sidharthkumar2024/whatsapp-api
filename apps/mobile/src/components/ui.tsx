import type { ComponentProps, ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { radius, shadow, space, usePalette } from "../theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

export function Screen({
  children,
  scroll = true,
  contentStyle,
  edges = ["left", "right", "bottom"],
}: {
  children: ReactNode;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  edges?: Edge[];
}) {
  const colors = usePalette();
  const content = scroll ? (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.screenContent, contentStyle]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.screenContent, styles.flex, contentStyle]}>{children}</View>
  );
  return (
    <SafeAreaView
      edges={edges}
      style={[styles.flex, { backgroundColor: colors.background }]}
    >
      {content}
    </SafeAreaView>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  const colors = usePalette();
  return (
    <View style={styles.pageHeader}>
      <View style={styles.headerCopy}>
        {eyebrow ? (
          <Text style={[styles.eyebrow, { color: colors.primary }]}>{eyebrow}</Text>
        ) : null}
        <Text style={[styles.pageTitle, { color: colors.text }]}>{title}</Text>
        {subtitle ? (
          <Text style={[styles.pageSubtitle, { color: colors.textMuted }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}

/** Transparent edge bevel; never intercepts touches or paints over the text. */
export function SurfaceSheen({ rounded = radius.lg }: { rounded?: number }) {
  return <View accessible={false} pointerEvents="none" style={[styles.surfaceSheen, { borderRadius: rounded }]} />;
}

export function Card({
  children,
  style,
  muted = false,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  muted?: boolean;
}) {
  const colors = usePalette();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: muted ? colors.surfaceMuted : colors.surface,
          borderColor: colors.border,
        },
        style,
      ]}
    >
      <SurfaceSheen />
      {children}
    </View>
  );
}

export function SectionHeader({
  title,
  caption,
  action,
}: {
  title: string;
  caption?: string;
  action?: ReactNode;
}) {
  const colors = usePalette();
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.headerCopy}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
        {caption ? (
          <Text style={[styles.sectionCaption, { color: colors.textMuted }]}>
            {caption}
          </Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}

export function Badge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "success" | "warning" | "danger" | "info";
}) {
  const colors = usePalette();
  const tones = {
    neutral: [colors.surfaceMuted, colors.textMuted],
    success: [colors.primarySoft, colors.primaryStrong],
    warning: [colors.warningSoft, colors.warning],
    danger: [colors.dangerSoft, colors.danger],
    info: [colors.infoSoft, colors.info],
  } as const;
  const [backgroundColor, color] = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor }]}>
      <Text style={[styles.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

export function PrimaryButton({
  label,
  icon,
  busy = false,
  compact = false,
  style,
  ...props
}: PressableProps & {
  label: string;
  icon?: IconName;
  busy?: boolean;
  compact?: boolean;
}) {
  const colors = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy || props.disabled}
      style={(state) => [
        styles.primaryButton,
        compact && styles.compactButton,
        { backgroundColor: colors.primaryStrong },
        (busy || props.disabled) && styles.disabled,
        state.pressed && styles.pressed,
        typeof style === "function" ? style(state) : style,
      ]}
      {...props}
    >
      <SurfaceSheen rounded={radius.md} />
      {busy ? (
        <ActivityIndicator color={colors.onPrimary} size="small" />
      ) : (
        <>
          {icon ? <Ionicons color={colors.onPrimary} name={icon} size={17} /> : null}
          <Text style={[styles.primaryButtonText, { color: colors.onPrimary }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  ...props
}: PressableProps & { icon: IconName; label: string }) {
  const colors = usePalette();
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={8}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: colors.surfaceMuted },
        pressed && styles.pressed,
      ]}
      {...props}
    >
      <SurfaceSheen rounded={16} />
      <Ionicons color={colors.text} name={icon} size={20} />
    </Pressable>
  );
}

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const colors = usePalette();
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.primarySoft },
      ]}
    >
      <Text style={[styles.avatarText, { color: colors.primaryStrong }]}>{initials}</Text>
    </View>
  );
}

export function MetricCard({
  label,
  value,
  icon,
  tone = "primary",
}: {
  label: string;
  value: string | number;
  icon: IconName;
  tone?: "primary" | "info" | "warning";
}) {
  const colors = usePalette();
  const color = tone === "info" ? colors.info : tone === "warning" ? colors.warning : colors.primary;
  return (
    <Card style={styles.metricCard}>
      <View style={[styles.metricIcon, { backgroundColor: `${color}1A` }]}>
        <Ionicons color={color} name={icon} size={19} />
      </View>
      <Text style={[styles.metricValue, { color: colors.text }]}>{value}</Text>
      <Text style={[styles.metricLabel, { color: colors.textMuted }]}>{label}</Text>
    </Card>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  const colors = usePalette();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}
    >
      <Ionicons color={colors.danger} name="alert-circle-outline" size={18} />
      <Text style={[styles.bannerText, { color: colors.danger }]}>{message}</Text>
    </View>
  );
}

export function StateView({
  icon = "leaf-outline",
  title,
  body,
  loading = false,
  action,
}: {
  icon?: IconName;
  title: string;
  body: string;
  loading?: boolean;
  action?: ReactNode;
}) {
  const colors = usePalette();
  return (
    <View style={styles.stateView}>
      <View style={[styles.stateIcon, { backgroundColor: colors.primarySoft }]}>
        {loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Ionicons color={colors.primary} name={icon} size={26} />
        )}
      </View>
      <Text style={[styles.stateTitle, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.stateBody, { color: colors.textMuted }]}>{body}</Text>
      {action}
    </View>
  );
}

export function ListChevron() {
  const colors = usePalette();
  return <Ionicons color={colors.textMuted} name="chevron-forward" size={19} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screenContent: { padding: space.lg, paddingBottom: 40, gap: space.lg },
  pageHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  headerCopy: { flex: 1 },
  eyebrow: { fontSize: 11, fontWeight: "800", letterSpacing: 1.4, textTransform: "uppercase" },
  pageTitle: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.4, marginTop: 2 },
  pageSubtitle: { fontSize: 14, lineHeight: 20, marginTop: 5 },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: space.lg, ...shadow, shadowOpacity: 0.04, elevation: 1 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  sectionTitle: { fontSize: 17, fontWeight: "800", letterSpacing: -0.2 },
  sectionCaption: { fontSize: 13, lineHeight: 19, marginTop: 2 },
  badge: { alignSelf: "flex-start", borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 5 },
  badgeText: { fontSize: 11, fontWeight: "700", letterSpacing: 0.3, textTransform: "uppercase" },
  surfaceSheen: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1, borderTopColor: "rgba(255, 255, 255, 0.28)", borderLeftColor: "rgba(255, 255, 255, 0.08)", borderRightColor: "rgba(255, 255, 255, 0.08)", borderBottomColor: "rgba(0, 0, 0, 0.08)" },
  primaryButton: { minHeight: 48, borderRadius: radius.md, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  compactButton: { minHeight: 48, paddingHorizontal: 12 },
  primaryButtonText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  pressed: { opacity: 0.76, transform: [{ scale: 0.99 }] },
  disabled: { opacity: 0.48 },
  iconButton: { borderWidth: 1, borderColor: "rgba(127, 145, 134, 0.16)", width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  avatar: { alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 14, fontWeight: "900" },
  metricCard: { flex: 1, minWidth: 142, padding: 14 },
  metricIcon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  metricValue: { fontSize: 24, fontWeight: "900", letterSpacing: -0.6 },
  metricLabel: { fontSize: 13, marginTop: 2 },
  banner: { borderWidth: 1, borderRadius: radius.md, padding: 12, flexDirection: "row", gap: 9, alignItems: "flex-start" },
  bannerText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: "600" },
  stateView: { alignItems: "center", justifyContent: "center", paddingVertical: 44, paddingHorizontal: 26 },
  stateIcon: { width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  stateTitle: { fontSize: 17, fontWeight: "800", textAlign: "center" },
  stateBody: { fontSize: 14, lineHeight: 21, textAlign: "center", marginTop: 5, marginBottom: 14 },
});
