import { useCallback, useEffect, useRef, useState } from "react";
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { File } from "expo-file-system";
import { AppState, Linking, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radius, usePalette } from "../theme";
import { IconButton, PrimaryButton } from "./ui";

type Phase = "ready" | "preparing" | "recording" | "stopping" | "review";
const backgrounded = () => AppState.currentState === "background";

function discard(uri: string | null) {
  if (!uri) return;
  try { new File(uri).delete(); } catch { /* Only a local cache file is involved. */ }
}

function formatDuration(duration: number) {
  const seconds = Math.floor(duration / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function VoiceRecordingSheet({ onClose, onSend, disabled, sending, sendError }: {
  onClose: () => void;
  onSend: (uri: string) => void;
  disabled: boolean;
  sending: boolean;
  sendError: string | null;
}) {
  const colors = usePalette();
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 250);
  const [uri, setUri] = useState<string | null>(null);
  const player = useAudioPlayer(uri);
  const playback = useAudioPlayerStatus(player);
  const [phase, setPhase] = useState<Phase>("ready");
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [settingsNeeded, setSettingsNeeded] = useState(false);
  const alive = useRef(true);
  const current = useRef<Phase>("ready");
  const recordingUri = useRef<string | null>(null);
  const recordingMode = useRef(false);

  const move = useCallback((next: Phase) => { current.current = next; setPhase(next); }, []);
  const resetMode = useCallback(async () => {
    if (!recordingMode.current) return;
    recordingMode.current = false;
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
  }, []);

  const stop = useCallback(async () => {
    if (current.current !== "recording") return;
    move("stopping");
    try {
      const length = recorder.getStatus().durationMillis;
      await recorder.stop();
      recordingUri.current = recorder.uri;
      await resetMode();
      if (!alive.current) { discard(recordingUri.current); return; }
      if (!recordingUri.current || length <= 0) throw Error("Empty recording");
      setUri(recordingUri.current);
      setDuration(length);
      move("review");
    } catch {
      await resetMode();
      if (alive.current) { setError("Could not save that recording. Try recording again."); move("ready"); }
    }
  }, [move, recorder, resetMode]);

  useEffect(() => {
    alive.current = true;
    const listener = AppState.addEventListener("change", (state) => { if (state === "background") void stop(); });
    return () => {
      alive.current = false;
      listener.remove();
      discard(recordingUri.current ?? recorder.uri);
      void resetMode();
    };
  }, [recorder, resetMode, stop]);

  async function record() {
    if (current.current !== "ready" && current.current !== "review") return;
    player.pause();
    discard(recordingUri.current);
    recordingUri.current = null;
    setUri(null);
    setError(null);
    setSettingsNeeded(false);
    move("preparing");
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!alive.current) return;
      if (!permission.granted) {
        setSettingsNeeded(!permission.canAskAgain);
        setError("Allow microphone access to record a voice message.");
        move("ready");
        return;
      }
      recordingMode.current = true;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      if (!alive.current || backgrounded()) throw Error("Recorder is no longer in the foreground");
      await recorder.prepareToRecordAsync();
      if (!alive.current || backgrounded()) throw Error("Recorder is no longer in the foreground");
      recorder.record();
      move("recording");
    } catch {
      await resetMode();
      if (alive.current) { setError("Could not start recording. Check microphone access and try again."); move("ready"); }
    }
  }

  const working = phase === "preparing" || phase === "stopping";
  const canClose = !working && phase !== "recording" && !sending;

  return (
    <Modal visible animationType="slide" onRequestClose={() => { if (canClose) onClose(); }} transparent>
      <View style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Voice message</Text>
            <IconButton icon="close" label="Discard recording" disabled={!canClose} onPress={onClose} />
          </View>
          {error || sendError ? <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error || sendError}</Text> : null}
          {settingsNeeded ? (
            <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} style={styles.textButton}>
              <Text style={[styles.label, { color: colors.primary }]}>Open Settings</Text>
            </Pressable>
          ) : null}
          {phase === "recording" ? <Text style={[styles.label, { color: colors.text }]}>Recording · {formatDuration(recorderState.durationMillis)}</Text> : null}
          {phase === "review" && uri ? (
            <>
              <View style={[styles.playback, { backgroundColor: colors.surfaceMuted }]}>
                <IconButton
                  icon={playback.playing ? "pause" : "play"}
                  label={playback.playing ? "Pause recording" : "Play recording"}
                  onPress={async () => { if (playback.playing) player.pause(); else { if (playback.didJustFinish) await player.seekTo(0); player.play(); } }}
                />
                <Text style={[styles.label, { color: colors.text }]}>{formatDuration(duration)}</Text>
              </View>
              <View style={styles.heading}>
                <Pressable accessibilityRole="button" disabled={sending} onPress={() => void record()} style={styles.textButton}>
                  <Text style={[styles.label, { color: colors.primary }]}>Record again</Text>
                </Pressable>
                <PrimaryButton busy={sending} compact disabled={disabled || sending} icon="send" label="Send audio" onPress={() => { player.pause(); onSend(uri); }} />
              </View>
            </>
          ) : <PrimaryButton busy={working} icon={phase === "recording" ? "stop" : "mic"} label={phase === "recording" ? "Stop recording" : "Start recording"} onPress={() => phase === "recording" ? void stop() : void record()} />}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { paddingHorizontal: 16, paddingTop: 10, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, gap: 12 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { fontSize: 20, fontWeight: "800" },
  label: { fontSize: 14, fontWeight: "700" },
  textButton: { minHeight: 42, justifyContent: "center", paddingHorizontal: 3 },
  playback: { flexDirection: "row", alignItems: "center", borderRadius: radius.md, paddingHorizontal: 5, gap: 7 },
});
