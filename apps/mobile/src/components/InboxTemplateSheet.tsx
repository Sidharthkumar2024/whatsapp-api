import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiClientError } from "../lib/api";
import { radius, usePalette } from "../theme";
import { IconButton, PrimaryButton } from "./ui";

interface ApprovedTemplate {
  id: string;
  name: string;
  language: string;
  bodyText: string;
  bodyParamsCount: number;
  buttons: { text: string }[];
}

export function InboxTemplateSheet({ conversationId, onClose, onSend, sending, disabled, sendError }: {
  conversationId: string;
  onClose: () => void;
  onSend: (templateId: string, bodyParams: string[]) => void;
  sending: boolean;
  disabled: boolean;
  sendError: string | null;
}) {
  const colors = usePalette();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<ApprovedTemplate[] | null>(null);
  const [selected, setSelected] = useState<ApprovedTemplate | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => { setError(null); setItems(null); setAttempt((value) => value + 1); }, []);

  useEffect(() => {
    let alive = true;
    void api.get<ApprovedTemplate[]>(`/api/v1/conversations/${encodeURIComponent(conversationId)}/approved-templates`).then((data) => {
      if (alive) setItems(data);
    }, (reason) => {
      if (alive) setError(reason instanceof ApiClientError ? reason.message : "Could not load approved templates.");
    });
    return () => { alive = false; };
  }, [conversationId, attempt]);

  const phrase = query.trim().toLowerCase();
  const visible = items?.filter((item) => [item.name.replace(/_/g, " "), item.language, item.bodyText].some((value) => value.toLowerCase().includes(phrase)));
  const preview = selected?.bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (placeholder, position: string) => params[Number(position) - 1]?.trim() || placeholder);
  const fieldStyle = [styles.field, { borderColor: colors.border, color: colors.text }];

  return (
    <Modal visible animationType="slide" transparent onRequestClose={() => { if (!sending) onClose(); }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 12 }]}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{selected ? "Review template" : "WhatsApp templates"}</Text>
            <IconButton icon="close" label="Close templates" disabled={sending} onPress={onClose} />
          </View>
          {sendError ? <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{sendError}</Text> : null}
          {!selected ? (
            error ? (
              <View style={styles.feedback}>
                <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error}</Text>
                <PrimaryButton compact label="Retry" onPress={retry} />
              </View>
            ) : items ? (
              <>
                <TextInput accessibilityLabel="Search templates" autoCapitalize="none" onChangeText={setQuery} placeholder="Search templates" placeholderTextColor={colors.textMuted} style={fieldStyle} value={query} />
                <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
                  {visible?.map((item) => (
                    <Pressable key={item.id} onPress={() => { setSelected(item); setParams(Array.from({ length: item.bodyParamsCount }, () => "")); }} accessibilityRole="button" style={[styles.row, { borderColor: colors.border }]}>
                      <Text style={[styles.label, { color: colors.text }]}>{item.name.replace(/_/g, " ")} · {item.language}</Text>
                      <Text numberOfLines={2} style={{ color: colors.textMuted }}>{item.bodyText}</Text>
                    </Pressable>
                  ))}
                  {visible?.length === 0 ? <Text style={[styles.feedback, { color: colors.textMuted }]}>{items.length ? "No templates match your search." : "No approved templates are available for this conversation."}</Text> : null}
                </ScrollView>
              </>
            ) : <ActivityIndicator accessibilityLabel="Loading templates" color={colors.primary} style={styles.feedback} />
          ) : (
            <>
              <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
                <Text style={[styles.label, { color: colors.text }]}>{selected.name.replace(/_/g, " ")} · {selected.language}</Text>
                <View style={[styles.preview, { backgroundColor: colors.surfaceMuted }]}>
                  <Text selectable style={{ color: colors.text }}>{preview}</Text>
                  {selected.buttons.map((button, index) => <Text key={index} style={[styles.label, { color: colors.primary }]}>{button.text}</Text>)}
                </View>
                {params.map((value, index) => (
                  <View key={index} style={styles.parameter}>
                    <Text style={[styles.label, { color: colors.text }]}>Variable {index + 1}</Text>
                    <TextInput
                      accessibilityLabel={`Template variable ${index + 1}`}
                      editable={!sending}
                      maxLength={1000}
                      onChangeText={(next) => setParams((values) => values.map((param, i) => i === index ? next.replace(/[\r\n\t]+/g, " ") : param))}
                      style={fieldStyle}
                      value={value}
                    />
                  </View>
                ))}
              </ScrollView>
              <View style={styles.heading}>
                <Pressable accessibilityRole="button" disabled={sending} onPress={() => setSelected(null)} style={styles.back}>
                  <Text style={[styles.label, { color: colors.primary }]}>Change template</Text>
                </Pressable>
                <PrimaryButton busy={sending} compact disabled={sending || disabled || params.some((param) => !param.trim())} label="Send template" onPress={() => onSend(selected.id, params.map((param) => param.trim()))} />
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { maxHeight: "88%", paddingHorizontal: 16, paddingTop: 10, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, gap: 10 },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { fontSize: 20, fontWeight: "800" },
  list: { flexGrow: 0 },
  row: { minHeight: 54, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 9, gap: 4 },
  field: { borderRadius: radius.sm, borderWidth: 1, minHeight: 42, paddingHorizontal: 10 },
  feedback: { paddingVertical: 16, gap: 10 },
  label: { fontWeight: "700" },
  preview: { padding: 12, gap: 7, borderRadius: radius.md, marginVertical: 8 },
  parameter: { marginTop: 5, marginBottom: 7, gap: 5 },
  back: { justifyContent: "center", minHeight: 42, paddingHorizontal: 3 },
});
