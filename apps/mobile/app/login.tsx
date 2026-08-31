import { useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ErrorBanner, PrimaryButton } from "../src/components/ui";
import { radius, shadow, space, usePalette } from "../src/theme";
import { useAuth } from "../src/store/auth";

export default function LoginScreen() {
  const colors = usePalette();
  const router = useRouter();
  const signIn = useAuth((state) => state.signIn);
  const signingIn = useAuth((state) => state.signingIn);
  const error = useAuth((state) => state.error);
  const twoFactorRequired = useAuth((state) => state.twoFactorRequired);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit() {
    if (!email.trim() || !password) return;
    const ok = await signIn(
      email.trim(),
      password,
      twoFactorRequired ? twoFactorCode.trim() : undefined,
    );
    if (ok) router.replace("/(tabs)/inbox");
  }

  const disabled =
    signingIn ||
    !email.trim() ||
    !password ||
    (twoFactorRequired && twoFactorCode.trim().length < 6);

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
              accessibilityIgnoresInvertColors
              source={require("../assets/icon.png")}
              style={styles.logo}
            />
            <Text style={[styles.brandTitle, { color: colors.text }]}>NexaFlow AI</Text>
            <Text style={[styles.brandSubtitle, { color: colors.textMuted }]}>
              One focused inbox for every customer conversation.
            </Text>
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.cardHeading}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Welcome back</Text>
              <Text style={[styles.cardSubtitle, { color: colors.textMuted }]}>
                Sign in to your secure WhatsApp team inbox.
              </Text>
            </View>

            {error ? <ErrorBanner message={error} /> : null}

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>Work email</Text>
              <View style={[styles.inputShell, { borderColor: colors.border }]}>
                <Ionicons color={colors.textMuted} name="mail-outline" size={19} />
                <TextInput
                  accessibilityLabel="Work email"
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  keyboardType="email-address"
                  onChangeText={setEmail}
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
              <View style={[styles.inputShell, { borderColor: colors.border }]}>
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
                  hitSlop={8}
                  onPress={() => setShowPassword((current) => !current)}
                >
                  <Ionicons
                    color={colors.textMuted}
                    name={showPassword ? "eye-off-outline" : "eye-outline"}
                    size={20}
                  />
                </Pressable>
              </View>
            </View>

            {twoFactorRequired ? (
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.text }]}>Security code</Text>
                <View style={[styles.inputShell, { borderColor: colors.primary }]}>
                  <Ionicons color={colors.primary} name="shield-checkmark-outline" size={19} />
                  <TextInput
                    accessibilityLabel="Two-factor security code"
                    autoFocus
                    keyboardType="number-pad"
                    maxLength={8}
                    onChangeText={setTwoFactorCode}
                    onSubmitEditing={() => void handleSubmit()}
                    placeholder="6-digit code"
                    placeholderTextColor={colors.textMuted}
                    style={[styles.input, styles.codeInput, { color: colors.text }]}
                    value={twoFactorCode}
                  />
                </View>
                <Text style={[styles.helper, { color: colors.textMuted }]}>
                  Enter the code from your authenticator or the email we just sent.
                </Text>
              </View>
            ) : null}

            <PrimaryButton
              busy={signingIn}
              disabled={disabled}
              icon="arrow-forward"
              label={twoFactorRequired ? "Verify and continue" : "Sign in securely"}
              onPress={() => void handleSubmit()}
            />

            <View style={[styles.securityNote, { backgroundColor: colors.surfaceMuted }]}>
              <Ionicons color={colors.primary} name="shield-checkmark" size={17} />
              <Text style={[styles.securityText, { color: colors.textMuted }]}>
                Tokens are encrypted in the device keychain. Your tenant is selected from your account—not from this device.
              </Text>
            </View>
          </View>

          <Text style={[styles.footer, { color: colors.textMuted }]}>
            Need an account? Ask your workspace admin for a secure invitation.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", padding: space.xl, paddingVertical: 36 },
  brand: { alignItems: "center", alignSelf: "center", marginBottom: 26, maxWidth: 520, width: "100%" },
  logo: { width: 78, height: 78, borderRadius: 24, marginBottom: 14 },
  brandTitle: { fontSize: 29, fontWeight: "900", letterSpacing: -0.7 },
  brandSubtitle: { fontSize: 14, lineHeight: 20, marginTop: 5, textAlign: "center" },
  card: {
    alignSelf: "center",
    borderRadius: radius.xl,
    borderWidth: 1,
    gap: space.lg,
    maxWidth: 520,
    padding: space.xl,
    width: "100%",
    ...shadow,
  },
  cardHeading: { gap: 4 },
  cardTitle: { fontSize: 22, fontWeight: "800", letterSpacing: -0.35 },
  cardSubtitle: { fontSize: 13, lineHeight: 19 },
  field: { gap: 7 },
  label: { fontSize: 12, fontWeight: "800" },
  inputShell: { minHeight: 50, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 10 },
  input: { flex: 1, fontSize: 16, paddingVertical: 11 },
  codeInput: { letterSpacing: 4, fontWeight: "800" },
  helper: { fontSize: 11, lineHeight: 16 },
  securityNote: { flexDirection: "row", alignItems: "flex-start", gap: 9, borderRadius: radius.md, padding: 11 },
  securityText: { flex: 1, fontSize: 11, lineHeight: 16 },
  footer: { alignSelf: "center", maxWidth: 520, textAlign: "center", fontSize: 11, lineHeight: 17, marginTop: 18, paddingHorizontal: 12 },
});
