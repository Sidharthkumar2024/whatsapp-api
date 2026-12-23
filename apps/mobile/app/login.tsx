import { useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ErrorBanner, PrimaryButton, SurfaceSheen } from "../src/components/ui";
import { MOBILE_DISPLAY_NAME, PARTNER_APP_BRAND } from "../src/lib/appBrand";
import { API_BASE } from "../src/lib/api";
import { resolveAuthWebLinks } from "../src/lib/authWebLinks";
import { radius, shadow, space, usePalette } from "../src/theme";
import { useAuth } from "../src/store/auth";

const authWebLinks = resolveAuthWebLinks(API_BASE, __DEV__, PARTNER_APP_BRAND?.portalOrigin);

export default function LoginScreen() {
  const colors = usePalette();
  const router = useRouter();
  const signIn = useAuth((state) => state.signIn);
  const signingIn = useAuth((state) => state.signingIn);
  const error = useAuth((state) => state.error);
  const twoFactorRequired = useAuth((state) => state.twoFactorRequired);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challengeEmail, setChallengeEmail] = useState("");
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const submittedEmail = email.trim();
  const needsCode = twoFactorRequired && challengeEmail === submittedEmail.toLowerCase();
  const disabled = signingIn || !submittedEmail || !password || (needsCode && twoFactorCode.trim().length < 6);
  const submitLabel = needsCode ? "Verify and continue" : "Sign in";

  async function openAccountPage(action: keyof typeof authWebLinks) {
    setLinkError(null);
    try {
      await Linking.openURL(authWebLinks[action]);
    } catch {
      setLinkError("Couldn't open the browser. Try the link again.");
    }
  }

  async function handleSubmit() {
    if (disabled) return;
    setChallengeEmail(submittedEmail.toLowerCase());
    const ok = await signIn(
      submittedEmail,
      password,
      needsCode ? twoFactorCode.trim() : undefined,
    );
    if (ok) router.replace("/(tabs)/inbox");
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.brand}>
            <Image
              accessible={false}
              accessibilityIgnoresInvertColors
              source={require("../assets/icon.png")}
              style={styles.logo}
            />
            <Text style={[styles.brandName, { color: colors.text }]}>{MOBILE_DISPLAY_NAME}</Text>
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <SurfaceSheen />
            <View style={styles.cardHeading}>
              <Text accessibilityRole="header" style={[styles.cardTitle, { color: colors.text }]}>Welcome back</Text>
              <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
                Sign in to {MOBILE_DISPLAY_NAME}.
              </Text>
            </View>

            {error ? <ErrorBanner message={error} /> : null}
            {linkError ? <ErrorBanner message={linkError} /> : null}

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>Work email</Text>
              <View style={[styles.inputShell, { borderColor: colors.controlBorder }]}>
                <Ionicons color={colors.textMuted} name="mail-outline" size={19} />
                <TextInput
                  accessibilityLabel="Work email"
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  keyboardType="email-address"
                  onChangeText={(value) => {
                    setEmail(value);
                    setTwoFactorCode("");
                  }}
                  placeholder="you@company.com"
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="next"
                  style={[styles.input, { color: colors.text }]}
                  value={email}
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>Password</Text>
              <View style={[styles.inputShell, { borderColor: colors.controlBorder }]}>
                <Ionicons color={colors.textMuted} name="lock-closed-outline" size={19} />
                <TextInput
                  accessibilityLabel="Password"
                  autoComplete="password"
                  onChangeText={setPassword}
                  onSubmitEditing={() => void handleSubmit()}
                  placeholder="Enter your password"
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showPassword}
                  style={[styles.input, { color: colors.text }]}
                  value={password}
                />
                <Pressable
                  accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                  accessibilityRole="button"
                  hitSlop={8}
                  style={styles.passwordToggle}
                  onPress={() => setShowPassword((current) => !current)}
                >
                  <Ionicons
                    color={colors.textMuted}
                    name={showPassword ? "eye-off-outline" : "eye-outline"}
                    size={20}
                  />
                </Pressable>
              </View>
              <Pressable accessibilityRole="link" hitSlop={8} style={styles.forgotPassword} onPress={() => void openAccountPage("resetPassword")}>
                <Text style={[styles.accountLink, { color: colors.primary }]}>Forgot password?</Text>
              </Pressable>
            </View>

            {needsCode ? (
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.text }]}>Verification or recovery code</Text>
                <View style={[styles.inputShell, { borderColor: colors.primary }]}>
                  <Ionicons color={colors.primary} name="shield-checkmark-outline" size={19} />
                  <TextInput
                    accessibilityLabel="Verification or recovery code"
                    autoCapitalize="none"
                    autoComplete="one-time-code"
                    autoCorrect={false}
                    autoFocus
                    maxLength={32}
                    onChangeText={setTwoFactorCode}
                    onSubmitEditing={() => void handleSubmit()}
                    placeholder="Enter your code"
                    placeholderTextColor={colors.textMuted}
                    style={[styles.input, styles.codeInput, { color: colors.text }]}
                    value={twoFactorCode}
                  />
                </View>
                <Text style={[styles.helper, { color: colors.textMuted }]}>
                  Use the code from your email or authenticator app, or enter a recovery code.
                </Text>
              </View>
            ) : null}

            <PrimaryButton
              accessibilityLabel={submitLabel}
              busy={signingIn}
              disabled={disabled}
              icon="arrow-forward"
              label={submitLabel}
              onPress={() => void handleSubmit()}
            />
          </View>

          <View style={styles.footer}>
            <Text style={[styles.helper, { color: colors.textMuted }]}>Need an account?</Text>
            <Pressable accessibilityRole="link" hitSlop={8} style={styles.accountAction} onPress={() => void openAccountPage("signup")}>
              <Text style={[styles.accountLink, { color: colors.primary }]}>Create account</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", padding: space.lg, paddingVertical: 24 },
  brand: { flexDirection: "row", alignItems: "center", alignSelf: "center", gap: 12, marginBottom: 24, maxWidth: 440, width: "100%" },
  logo: { width: 48, height: 48, borderRadius: 14, borderWidth: 1, borderColor: "rgba(255, 255, 255, 0.22)" },
  brandName: { flex: 1, fontSize: 18, lineHeight: 24, fontWeight: "800", letterSpacing: -0.3 },
  card: {
    alignSelf: "center",
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: space.lg,
    maxWidth: 440,
    padding: space.xl,
    width: "100%",
    ...shadow,
    shadowOpacity: 0.05,
    elevation: 2,
  },
  cardHeading: { gap: 4 },
  cardTitle: { fontSize: 26, lineHeight: 32, fontWeight: "800", letterSpacing: -0.4 },
  cardSubtitle: { fontSize: 14, lineHeight: 21 },
  field: { gap: 7 },
  label: { fontSize: 13, fontWeight: "700" },
  inputShell: { minHeight: 50, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 10 },
  input: { flex: 1, fontSize: 16, paddingVertical: 11 },
  codeInput: { letterSpacing: 4, fontWeight: "800" },
  helper: { fontSize: 13, lineHeight: 19 },
  accountLink: { fontSize: 14, fontWeight: "700" },
  passwordToggle: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", marginRight: -12 },
  accountAction: { minHeight: 48, justifyContent: "center" },
  forgotPassword: { alignSelf: "flex-end", minHeight: 48, justifyContent: "center" },
  footer: { alignSelf: "center", alignItems: "center", flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 7, marginTop: 12 },
});
