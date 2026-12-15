import { useCallback, useRef, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Card, IconButton, PageHeader, PrimaryButton, Screen } from "../../src/components/ui";
import { callAccount, callRequest, type CallAccount } from "../../src/lib/callAccount";
import { nativeCallingSupported } from "../../src/lib/callingPlatform";
import { useAuth } from "../../src/store/auth";
import { space, usePalette } from "../../src/theme";

type Availability = "checking" | "disabled" | "unconfigured" | "beta" | "error";
const base = "/api/v1/whatsapp-calls";

export default function WhatsAppCallingScreen() {
  const user = useAuth(state => state.user);
  if (!user) return null;
  const account = callAccount(user);
  return <CallingAvailability key={account?.key ?? "no-call-access"} account={account} />;
}

/** Read-only discovery. Opening this page never requests audio or starts a call. */
function CallingAvailability({ account }: { account: CallAccount | null }) {
  const colors = usePalette(), router = useRouter();
  const [state, setState] = useState<Availability>("checking");
  const [revision, setRevision] = useState(0);
  const retryGeneration = useRef(0);
  const [numberCount, setNumberCount] = useState(0);
  const supported = nativeCallingSupported();
  useFocusEffect(useCallback(() => {
    let active = true;
    const current = () => active && retryGeneration.current === revision && Boolean(account && callAccount(useAuth.getState().user)?.key === account.key);
    if (!account) return () => { active = false; };
    setState("checking"); setNumberCount(0);
    void (async () => {
      try {
        const discovery = await callRequest<{ enabled: boolean }>(account, current, "get", `${base}/discovery`);
        if (!current()) return;
        if (discovery.enabled !== true) { setState("disabled"); return; }
        const data = await callRequest<{ numbers: unknown[]; calls: unknown[] }>(account, current, "get", base);
        if (!current()) return;
        if (!Array.isArray(data.numbers) || !Array.isArray(data.calls)) throw new Error("Unverified calling response");
        setNumberCount(data.numbers.length);
        setState(data.numbers.length || data.calls.length ? "beta" : "unconfigured");
      } catch { if (current()) setState("error"); }
    })();
    return () => { active = false; };
  }, [account, revision]));
  const unavailable = !supported || state === "disabled" || state === "unconfigured";
  const title = !account ? "Calling access restricted" : state === "checking" ? "Checking availability" : state === "error" ? "Availability not verified" : unavailable ? "Coming soon for this account or device" : "Incoming calls · Beta";
  return <Screen>
    <View style={styles.back}><IconButton icon="arrow-back" label="Back to Inbox" onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/inbox")} /></View>
    <PageHeader title="WhatsApp Calling" eyebrow="Beta" subtitle="Human voice calls through Meta WhatsApp." />
    <Card>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.title, { color: colors.text }]}>{title}</Text>
      {!account ? <Text style={[styles.body, { color: colors.textMuted }]}>Your account role does not have access to WhatsApp call controls.</Text> : <>
        {state === "checking" && <ActivityIndicator accessibilityLabel="Checking WhatsApp Calling availability" color={colors.primary} />}
        {state === "error" && <Text style={[styles.body, { color: colors.textMuted }]}>Calling access could not be checked. Check your connection and try again. No call was started.</Text>}
        {state === "disabled" && <Text style={[styles.body, { color: colors.textMuted }]}>Calling is not enabled for your account. Platform rollout, role permissions and Meta number setup still apply.</Text>}
        {state === "unconfigured" && <Text style={[styles.body, { color: colors.textMuted }]}>No WhatsApp number is available within your calling access. Your administrator needs to complete number setup.</Text>}
        {state === "beta" && <Text style={[styles.body, { color: colors.textMuted }]}>{numberCount} {numberCount === 1 ? "number is" : "numbers are"} visible to your calling role. Meta calling eligibility, number settings and webhook setup must also be verified. This count is not an approval confirmation.</Text>}
        {!supported && <Text style={[styles.body, { color: colors.textMuted }]}>Native call audio is unavailable on this device or browser. Use a supported Android build or the web workspace calling panel.</Text>}
        {supported && state === "beta" && <Text style={[styles.body, { color: colors.textMuted }]}>The WhatsApp Calling button appears while the app is open. Incoming calls that your role can answer appear there. Microphone access is requested only after you choose Answer.</Text>}
      {state === "beta" && <PrimaryButton label="View call history" icon="time-outline" onPress={() => router.push("./whatsapp-call-history")} />}
        <PrimaryButton label="Recheck availability" icon="refresh" busy={state === "checking"} onPress={() => { retryGeneration.current += 1; setRevision(retryGeneration.current); }} />
      </>}
    </Card>
    <Card muted>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Keep the app open</Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>Android calling is foreground-only. Leaving the app or locking the device stops local call audio. This build does not provide background ringing.</Text>
    </Card>
    <Card muted>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Outgoing WhatsApp calls · Coming soon</Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>Starting a new WhatsApp call is not available in this version. The phone icon inside a conversation opens the device phone dialer and uses your phone service.</Text>
    </Card>
  </Screen>;
}
const styles = StyleSheet.create({ back: { alignSelf: "flex-start" }, title: { fontSize: 17, lineHeight: 23, fontWeight: "700" }, body: { fontSize: 14, lineHeight: 21, marginTop: space.sm, marginBottom: space.md } });
