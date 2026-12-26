import { useCallback, useEffect, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ComposerEmojiTray } from "../../src/components/ComposerEmojiTray";
import { Appear } from "../../src/components/kit/Appear";
import { ConversationSkeleton } from "../../src/components/kit/Skeleton";
import { InboxTemplateSheet } from "../../src/components/InboxTemplateSheet";
import { OutboxReview } from "../../src/components/OutboxReview";
import { VoiceRecordingSheet } from "../../src/components/VoiceRecordingSheet";
import { Avatar, PrimaryButton } from "../../src/components/ui";
import { API_BASE, api, ApiClientError, authSession, uploadMobileMedia } from "../../src/lib/api";
import { appendEmoji, messageDayLabel } from "../../src/lib/chatFormat";
import { mergeConversationMessages } from "../../src/lib/conversationMessages";
import { channelComposerCapabilities, channelInfo, isInboxChannelEnabled, parseChannelAvailability, type ChannelAvailability } from "../../src/lib/inboxChannels";
import { createChannelRequestGuard } from "../../src/lib/channelRequestGuard";
import { flushQueuedMessages, listQueuedMessages, queueTextMessage, subscribeOutbox } from "../../src/lib/outbox";
import { subscribe } from "../../src/lib/socket";
import { isOutboxAccountCurrent, sendOutboxText } from "../../src/lib/outboxTransport";
import { useAuth } from "../../src/store/auth";
import { useToast } from "../../src/store/toast";
import { radius, shadow, usePalette } from "../../src/theme";

interface ReplySnippet {
  id: string;
  content: string;
  direction: "INBOUND" | "OUTBOUND";
  mediaType?: string | null;
}

interface MessageReaction {
  emoji: string;
  from: "CUSTOMER" | "AGENT";
}

interface MessageRow {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  status?: string | null;
  content: string;
  createdAt: string;
  mediaUrl?: string | null;
  mediaType?: "image" | "video" | "audio" | "document" | null;
  reactions?: MessageReaction[] | null;
  replyTo?: ReplySnippet | null;
}

interface ConversationDetail {
  id: string;
  channel?: string;
  isActive: boolean;
  signatureRequired?: boolean;
  contact: { id: string; name: string; phoneNumber: string; avatar?: string | null };
  messages: MessageRow[];
  olderMessagesCursor?: string | null;
}

interface ReplyResponse {
  message: MessageRow;
}

const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const nativeAudioRecording = Platform.OS === "android" || Platform.OS === "ios";

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiClientError ? error.message : fallback;
}

function mediaUrl(value?: string | null): string | null {
  if (!value) return null;
  return value.startsWith("http") ? value : `${API_BASE}${value}`;
}

function quotedPreview(message?: ReplySnippet | null): string {
  if (!message) return "";
  if (message.content.trim()) return message.content.trim();
  if (message.mediaType === "image") return "📷 Photo";
  if (message.mediaType === "video") return "🎥 Video";
  if (message.mediaType === "audio") return "🎤 Voice message";
  return "📄 Document";
}

function DeliveryStatus({ status, color }: { status?: string | null; color: string }) {
  if (status === "HELD" || status === "SUBMITTING") return <Ionicons color={color} name="alert-circle-outline" size={13} />;
  if (status === "QUEUED") return <Ionicons color={color} name="time-outline" size={13} />;
  if (status === "FAILED") return <Ionicons color={color} name="alert-circle-outline" size={13} />;
  if (status === "READ") return <Ionicons color="#34B7F1" name="checkmark-done" size={15} />;
  if (status === "DELIVERED") return <Ionicons color={color} name="checkmark-done" size={15} />;
  return <Ionicons color={color} name="checkmark" size={14} />;
}

export default function ConversationRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuth(state => state.user);
  return <ConversationDetailScreen key={JSON.stringify([user?.tenantId, user?.id, id])} />;
}

function ConversationDetailScreen() {
  const colors = usePalette();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversationId = typeof id === "string" ? id : "";
  const tenantId = useAuth((state) => state.user?.tenantId) ?? "";
  const userId = useAuth((state) => state.user?.id) ?? "";
  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const channel = conversation?.channel;
  const [availability, setAvailability] = useState<ChannelAvailability | null>(null);
  const latestAvailability = useRef<ChannelAvailability | null>(null);
  const capabilities = channelComposerCapabilities(isInboxChannelEnabled(availability, channel) ? channel : undefined);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  const historyRevision = useRef(0);
  const historyRequest = useRef<symbol | null>(null);
  const historyPaged = useRef(false);
  const prependedMessages = useRef(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[] | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [tool, setTool] = useState<"voice" | "template" | "location" | null>(null);
  const [toolError, setToolError] = useState<string | null>(null);
  const [position, setPosition] = useState<Location.LocationObjectCoords | null>(null);
  const [signature, setSignature] = useState(false);
  const [signatureReady, setSignatureReady] = useState(false);
  const [actionMessage, setActionMessage] = useState<MessageRow | null>(null);
  const [replyingTo, setReplyingTo] = useState<MessageRow | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const listRef = useRef<FlatList<MessageRow>>(null);
  const inputRef = useRef<TextInput>(null);
  const [openedAt] = useState(() => Date.now());
  // True while the list follows the newest message. Only scrolling up turns it off.
  const nearEnd = useRef(true);
  const lastOffset = useRef(0);
  const lastMessageId = useRef<string | null>(null);
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const sendingText = useRef(false);
  const sendingRichReply = useRef(false);
  const mounted = useRef(true);
  const requests = useRef(createChannelRequestGuard(() => {
    const user = useAuth.getState().user;
    return user ? JSON.stringify([authSession.generation(), user.tenantId, user.id]) : null;
  }));
  const aiRequest = useRef(0);
  const clearComposerTools = useCallback(() => {
    aiRequest.current += 1;
    setSuggestions(null); setSuggesting(false); setTool(null); setPosition(null); setAttachmentsOpen(false); setEmojiOpen(false); setReplyingTo(null);
  }, []);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const signatureKey = `nexaflow_inbox_signature:${JSON.stringify([tenantId, userId])}`;
  useEffect(() => {
    if (!tenantId || !userId) return;
    let active = true;
    void AsyncStorage.getItem(signatureKey).then((value) => {
      if (active) setSignature(value === "enabled");
    }).catch(() => undefined).finally(() => { if (active) setSignatureReady(true); });
    return () => { active = false; };
  }, [signatureKey, tenantId, userId]);

  const load = useCallback(async () => {
    if (!conversationId || !tenantId || !userId) return false;
    const stillHere = requests.current.start();
    if (!stillHere()) return false;
    historyRevision.current += 1; historyRequest.current = null;
    setLoadingOlder(false); setOlderError(null); setError(null);
    try {
      const [data, queued, rawAvailability] = await Promise.all([
        api.get<ConversationDetail>(`/api/v1/conversations/${conversationId}`),
        listQueuedMessages({ tenantId, userId }, conversationId),
        api.get<unknown>("/api/v1/channel-availability"),
      ]);
      if (!stillHere()) return false;
      const nextAvailability = parseChannelAvailability(rawAvailability);
      if (!nextAvailability || data.id !== conversationId) throw new ApiClientError("CHANNELS_UNAVAILABLE", 503, "Channel availability could not be verified. Refresh before replying.");
      latestAvailability.current = nextAvailability; setAvailability(nextAvailability);
      if (!isInboxChannelEnabled(nextAvailability, data.channel)) clearComposerTools();
      const queuedRows: MessageRow[] = queued.map((item) => ({
        id: `queued:${item.id}`,
        direction: "OUTBOUND",
        status: item.state === "held" ? "HELD" : item.state === "sending" ? "SUBMITTING" : "QUEUED",
        content: item.body,
        createdAt: item.createdAt,
      }));
      if (!historyPaged.current) setOlderCursor(data.olderMessagesCursor ?? null);
      setConversation((current) => ({
        ...data,
        messages: mergeConversationMessages(
          current?.id === data.id ? current.messages.filter((message) => !message.id.startsWith("queued:")) : [],
          [...data.messages, ...queuedRows],
        ),
      }));
      void api
        .post(`/api/v1/conversations/${conversationId}/read`)
        .catch(() => undefined);
      return true;
    } catch (caught) {
      if (stillHere()) {
        latestAvailability.current = null; setAvailability(null); clearComposerTools();
        setError(errorMessage(caught, "Unable to load this conversation."));
        if (caught instanceof ApiClientError && (caught.status === 403 || caught.status === 404)) setConversation(null);
      }
      return false;
    } finally {
      if (stillHere()) setLoading(false);
    }
  }, [conversationId, tenantId, userId, clearComposerTools]);


  async function loadOlder() {
    if (!olderCursor || loading || historyRequest.current || !conversation) return;
    const current = requests.current.capture();
    const revision = historyRevision.current;
    const cursor = olderCursor;
    const request = Symbol("older-messages"); historyRequest.current = request;
    const stillHere = () => current() && historyRevision.current === revision && historyRequest.current === request;
    if (!stillHere()) return;
    setLoadingOlder(true); setOlderError(null);
    try {
      const page = await api.get<{ messages: MessageRow[]; olderMessagesCursor: string | null }>(`/api/v1/conversations/${conversationId}/messages?${new URLSearchParams({ before: cursor })}`);
      if (!stillHere()) return;
      if (!page || !Array.isArray(page.messages) || !(page.olderMessagesCursor === null || (typeof page.olderMessagesCursor === "string" && page.olderMessagesCursor.length > 0 && page.olderMessagesCursor.length <= 256)) || page.olderMessagesCursor === cursor) {
        throw new ApiClientError("INVALID_PAGE", 502, "Older message pagination could not be verified. Refresh before trying again.");
      }
      historyPaged.current = true;
      setConversation(previous => {
        if (!previous || previous.id !== conversationId) return previous;
        const merged = mergeConversationMessages(page.messages, previous.messages);
        if (merged.length > previous.messages.length) prependedMessages.current = true;
        return { ...previous, messages: merged };
      });
      setOlderCursor(page.olderMessagesCursor);
    } catch (caught) { if (stillHere()) setOlderError(errorMessage(caught, "Unable to load older messages.")); }
    finally { if (stillHere()) { historyRequest.current = null; setLoadingOlder(false); } }
  }

  useEffect(() => {
    if (!tenantId || !userId || !conversationId) return;
    let active = true;
    const unsubscribe = subscribeOutbox(() => {
      void listQueuedMessages({ tenantId, userId }, conversationId).then(items => {
        if (!active || !isOutboxAccountCurrent({ tenantId, userId })) return;
        setConversation(current => current?.id === conversationId ? { ...current, messages: mergeConversationMessages(
          current.messages.filter(row => !row.id.startsWith("queued:")),
          items.map(item => ({ id: `queued:${item.id}`, direction: "OUTBOUND" as const,
            status: item.state === "held" ? "HELD" : item.state === "sending" ? "SUBMITTING" : "QUEUED",
            content: item.body, createdAt: item.createdAt })),
        ) } : current);
      }).catch(() => undefined);
    });
    return () => { active = false; unsubscribe(); };
  }, [tenantId, userId, conversationId]);

  useFocusEffect(useCallback(() => {
    requests.current.focus(); latestAvailability.current = null; setAvailability(null); setLoading(true); setSuggesting(false); setSuggestions(null);
    if (!conversationId || !tenantId || !userId) {
      setLoading(false); setConversation(null); setError("Sign in and open a valid conversation from Chats.");
      return () => requests.current.blur();
    }
    void load();
    const current = requests.current.capture();
    const append = (payload: { conversationId?: string; message?: MessageRow }) => {
      if (!current() || payload.conversationId !== conversationId || !payload.message) return;
      setConversation((current) => {
        if (!current || current.messages.some((message) => message.id === payload.message!.id)) return current;
        return { ...current, messages: [...current.messages, payload.message!] };
      });
    };
    const inbound = subscribe("message:received", append);
    const outbound = subscribe("message:sent", append);
    const refresh = (event: { conversationId?: string }) => { if (current() && event.conversationId === conversationId) void load(); };
    const unsubscribe = subscribe("conversation:updated", refresh);
    const status = subscribe("message:status", refresh);
    return () => {
      requests.current.blur(); latestAvailability.current = null; aiRequest.current += 1;
      setAvailability(null); setTool(null); setAttachmentsOpen(false); setEmojiOpen(false); setActionMessage(null); setSuggestions(null);
      inbound(); outbound(); unsubscribe(); status();
    };
  }, [conversationId, tenantId, userId, load]));

  function captureAction() {
    const current = requests.current.capture();
    return () => current() && isInboxChannelEnabled(latestAvailability.current, channel);
  }

  useEffect(() => {
    if (!tenantId || !userId) return;
    const account = { tenantId, userId };
    return NetInfo.addEventListener((state) => {
      const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
      setOnline(connected);
      if (!connected) return;
      void flushQueuedMessages({ ...account, isCurrent: () => isOutboxAccountCurrent(account), send: sendOutboxText })
        .then(() => { if (isOutboxAccountCurrent(account)) void load(); })
        .catch(cause => { if (isOutboxAccountCurrent(account)) setError(cause instanceof Error ? cause.message : "Could not read the outbox."); });
    });
  }, [load, tenantId, userId]);

  useEffect(() => {
    if (!conversation?.messages.length) return;
    if (prependedMessages.current) { prependedMessages.current = false; return; }
    const newest = conversation.messages[conversation.messages.length - 1];
    const first = lastMessageId.current === null;
    if (lastMessageId.current === newest.id) return;
    lastMessageId.current = newest.id;
    // Someone reading older messages keeps their place when a customer writes.
    if (!first && !nearEnd.current && newest.direction === "INBOUND") { setUnseen((count) => count + 1); return; }
    const timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: !first }), 45);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change in the number of messages matters here
  }, [conversation?.messages.length]);

  useEffect(() => {
    // The list gets shorter when the keyboard opens; keep the newest message in view.
    const listener = Keyboard.addListener("keyboardDidShow", () => { if (nearEnd.current) listRef.current?.scrollToEnd({ animated: true }); });
    return () => listener.remove();
  }, []);

  function showLatest() {
    nearEnd.current = true; setAwayFromEnd(false); setUnseen(0);
    listRef.current?.scrollToEnd({ animated: true });
  }

  function appendMessage(message: MessageRow) {
    setConversation((current) => current && !current.messages.some((item) => item.id === message.id)
      ? { ...current, messages: [...current.messages, message] }
      : current);
  }

  async function sendText() {
    const body = draft.trim();
    const account = { tenantId, userId };
    if (!body || !conversation || !capabilities.text || !tenantId || !userId || sendingText.current || !isOutboxAccountCurrent(account)) return;
    const stillHere = captureAction();
    if (!stillHere()) return;
    const replyToMessageId = replyingTo?.id;
    sendingText.current = true; setSending(true); setError(null);
    try {
      // Persist before attempting HTTP; a lost response is held, never requeued as a fresh send.
      await queueTextMessage({ ...account, conversationId: conversation.id, body, replyToMessageId, ...(signature ? { includeSignature: true } : {}) });
      // A saved outbox item must not remain as a second editable draft after a focus change.
      if (mounted.current && isOutboxAccountCurrent(account)) setDraft(current => current.trim() === body ? "" : current);
      if (!stillHere()) return;
      setDraft(""); setReplyingTo(null); setSuggestions(null); setEmojiOpen(false);
      const connection = await NetInfo.fetch();
      if (!isOutboxAccountCurrent(account)) return;
      if (connection.isConnected && connection.isInternetReachable !== false) {
        await flushQueuedMessages({ ...account, isCurrent: () => isOutboxAccountCurrent(account), send: sendOutboxText });
        if (stillHere()) await load();
      } else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } catch (caught) {
      if (stillHere()) setError(caught instanceof Error ? caught.message : "Message could not be saved. Your text is still in the composer.");
    } finally {
      sendingText.current = false;
      setSending(false);
    }
  }

  async function getSuggestions() {
    const current = captureAction();
    if (!conversation || !capabilities.text || suggesting || !current()) return;
    const request = ++aiRequest.current;
    setSuggesting(true);
    setError(null);
    setEmojiOpen(false);
    setAttachmentsOpen(false);
    try {
      const result = await api.post<{ suggestions: string[] }>(`/api/v1/conversations/${conversation.id}/ai-reply-suggest`, {});
      if (!current() || request !== aiRequest.current) return;
      setSuggestions(result.suggestions ?? []);
    } catch (caught) {
      if (current() && request === aiRequest.current) setError(errorMessage(caught, "AI suggestions are unavailable right now."));
    } finally {
      if (current() && request === aiRequest.current) setSuggesting(false);
    }
  }

  async function sendAttachment(input: {
    uri: string;
    fileName: string;
    mimeType: string;
    kind: "image" | "video" | "audio" | "document";
  }) {
    const current = captureAction();
    if (!conversation || !online || !current() || sendingRichReply.current) return;
    if (!capabilities.image || (input.kind !== "image" && !capabilities.richMedia)) {
      setError("This channel supports text and image replies. Choose an image before uploading.");
      return;
    }
    sendingRichReply.current = true;
    const voice = input.kind === "audio";
    setAttachmentsOpen(false);
    setUploading(true);
    setError(null);
    setToolError(null);
    try {
      const uploaded = await uploadMobileMedia(input);
      if (!current()) return;
      const result = await api.postOnce<ReplyResponse>(`/api/v1/conversations/${conversation.id}/reply`, {
        body: voice ? "" : draft.trim(),
        mediaUrl: uploaded.url,
        mediaType: input.kind,
        ...(replyingTo ? { replyToMessageId: replyingTo.id } : {}),
      }, current);
      if (!current()) return;
      appendMessage(result.message);
      if (voice) setTool(null);
      else setDraft("");
      setReplyingTo(null);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (caught) {
      if (current()) {
        const message = errorMessage(caught, "Attachment could not be sent. Check the conversation before trying again.");
        if (voice) setToolError(message);
        else setError(message);
      }
    } finally {
      sendingRichReply.current = false;
      if (mounted.current) setUploading(false);
    }
  }

  function openTool(next: "voice" | "template" | "location") {
    if (!conversation || !online || uploading) return;
    if ((next === "voice" && !capabilities.voice) || (next === "template" && !capabilities.templates) || (next === "location" && !capabilities.location)) return;
    setPosition(null);
    setAttachmentsOpen(false);
    setEmojiOpen(false);
    setSuggestions(null);
    setToolError(null);
    setTool(next);
  }

  async function locate() {
    const current = captureAction();
    if (!capabilities.location || sendingRichReply.current || !current()) return;
    sendingRichReply.current = true;
    setUploading(true);
    setToolError(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!current()) return;
      if (!permission.granted) {
        setToolError("Allow location access before sharing your current position.");
        if (!permission.canAskAgain && Platform.OS !== "web") {
          Alert.alert("Location access needed", "Allow location access in Settings to share your current position.", [
            { text: "Cancel", style: "cancel" },
            { text: "Open Settings", onPress: () => void Linking.openSettings() },
          ]);
        }
        return;
      }
      if (!await Location.hasServicesEnabledAsync()) {
        if (current()) setToolError("Turn on location services and try again.");
        return;
      }
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (current()) setPosition(coords);
    } catch {
      if (current()) setToolError("Could not find your current location. Check location services and try again.");
    } finally {
      sendingRichReply.current = false;
      if (mounted.current) setUploading(false);
    }
  }

  async function sendToolReply(path: "reply" | "location", body: object) {
    const current = captureAction();
    if (!conversation || !online || !current() || sendingRichReply.current) return;
    if (path === "location" ? !capabilities.location : !capabilities.templates) return;
    sendingRichReply.current = true;
    setUploading(true);
    setToolError(null);
    try {
      const result = await api.postOnce<ReplyResponse>(`/api/v1/conversations/${conversation.id}/${path}`, body, current);
      if (!current()) return;
      appendMessage(result.message);
      setPosition(null);
      setTool(null);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (caught) {
      if (current()) setToolError(errorMessage(caught, "Send was not confirmed. Check the conversation before trying again."));
    } finally {
      sendingRichReply.current = false;
      if (mounted.current) setUploading(false);
    }
  }

  async function toggleSignature() {
    if (!capabilities.text || !signatureReady || conversation?.signatureRequired) return;
    const next = !signature;
    setSignature(next);
    setSignatureReady(false);
    try {
      await AsyncStorage.setItem(signatureKey, next ? "enabled" : "disabled");
    } catch {
      if (mounted.current) { setSignature(!next); setError("Could not save your signature preference."); }
    } finally {
      if (mounted.current) setSignatureReady(true);
    }
  }

  async function performAttachAction(action: "camera" | "gallery" | "document" | "location" | "template" | "signature") {
    try {
      switch (action) {
        case "camera": await takePhoto(); break;
        case "gallery": await pickGallery(); break;
        case "document": await pickDocument(); break;
        case "location": openTool("location"); break;
        case "template": openTool("template"); break;
        case "signature": await toggleSignature(); break;
      }
    } catch (caught) {
      if (mounted.current) setError(errorMessage(caught, "Could not open this action. Try again."));
    }
  }

  async function pickGallery() {
    const current = captureAction();
    if (!capabilities.image || !current()) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!current()) return;
    if (!permission.granted) {
      Alert.alert("Photo access needed", "Allow photo access in Settings to share from your gallery.", [
        { text: "Cancel", style: "cancel" },
        { text: "Open Settings", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: capabilities.richMedia ? ["images", "videos"] : ["images"], quality: 0.82 });
    if (!current()) return;
    const asset = result.assets?.[0];
    if (!result.canceled && asset) {
      const kind = asset.type === "video" ? "video" : "image";
      await sendAttachment({
        uri: asset.uri,
        fileName: asset.fileName ?? (kind === "video" ? "video.mp4" : "photo.jpg"),
        mimeType: asset.mimeType ?? (kind === "video" ? "video/mp4" : "image/jpeg"),
        kind,
      });
    }
  }

  async function takePhoto() {
    const current = captureAction();
    if (!capabilities.image || !current()) return;
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!current()) return;
    if (!permission.granted) {
      Alert.alert("Camera access needed", "Allow camera access in Settings to take a photo.", [
        { text: "Cancel", style: "cancel" },
        { text: "Open Settings", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.82 });
    if (!current()) return;
    const asset = result.assets?.[0];
    if (!result.canceled && asset) {
      await sendAttachment({
        uri: asset.uri,
        fileName: asset.fileName ?? "camera-photo.jpg",
        mimeType: asset.mimeType ?? "image/jpeg",
        kind: "image",
      });
    }
  }

  async function pickDocument() {
    const current = captureAction();
    if (!capabilities.richMedia || !current()) return;
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
    if (!current()) return;
    const asset = result.assets?.[0];
    if (!result.canceled && asset) {
      await sendAttachment({ uri: asset.uri, fileName: asset.name, mimeType: asset.mimeType ?? "application/octet-stream", kind: "document" });
    }
  }

  async function reactToMessage(message: MessageRow, emoji: string) {
    const current = captureAction();
    if (!conversation || !capabilities.reactions || message.id.startsWith("queued:") || !current()) return;
    setActionMessage(null);
    try {
      const result = await api.postOnce<{ message: MessageRow }>(`/api/v1/conversations/${conversation.id}/react`, {
        messageId: message.id,
        emoji,
      }, current);
      if (!current()) return;
      setConversation((current) => current ? {
        ...current,
        messages: current.messages.map((item) => item.id === message.id ? result.message : item),
      } : current);
      void Haptics.selectionAsync();
    } catch (caught) {
      if (current()) setError(errorMessage(caught, "Reaction could not be sent."));
    }
  }

  function beginReply(message: MessageRow) {
    if (!capabilities.quotedReply) return;
    setActionMessage(null);
    setReplyingTo(message);
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  async function copyMessage(message: MessageRow) {
    setActionMessage(null);
    await Clipboard.setStringAsync(message.content);
    // Android 13 and later show their own card for a copy.
    if (Platform.OS !== "android" || Number(Platform.Version) < 33) useToast.getState().show("Message copied");
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }

  const contact = conversation?.contact;
  const attachActions = ([
    { label: "Camera", icon: "camera", color: "#923AB1", action: "camera", disabled: !online },
    { label: "Gallery", icon: "images", color: "#6945BC", action: "gallery", disabled: !online },
    { label: "Document", icon: "document-text", color: "#2563A9", action: "document", disabled: !online },
    { label: "Current location", icon: "location", color: "#047B63", action: "location", disabled: !online },
    { label: "WhatsApp template", icon: "chatbox-ellipses", color: "#2B6F8C", action: "template", disabled: !online },
    { label: conversation?.signatureRequired ? "Signature required" : signature ? "Signature on" : "Signature off", icon: "create", color: "#655591", action: "signature", disabled: !signatureReady || Boolean(conversation?.signatureRequired) },
  ] as const).filter(item => item.action === "document" ? capabilities.richMedia : item.action === "location" ? capabilities.location : item.action === "template" ? capabilities.templates : item.action === "camera" || item.action === "gallery" ? capabilities.image : capabilities.text);
  const canRecord = capabilities.voice && nativeAudioRecording && !draft.trim();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.chatBackground }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable accessibilityLabel="Back to chats" hitSlop={8} onPress={() => router.back()} style={styles.headerButton}>
          <Ionicons color={colors.text} name="arrow-back" size={24} />
        </Pressable>
        <Avatar name={contact?.name || contact?.phoneNumber || "Contact"} size={40} />
        <View style={styles.contactCopy}>
          <Text numberOfLines={1} style={[styles.contactName, { color: colors.text }]}>{contact?.name || "Conversation"}</Text>
          <Text numberOfLines={1} style={[styles.contactStatus, { color: colors.textMuted }]}>
            {contact ? `${channelInfo(channel)?.label ?? "Customer chat"}${channel === "WHATSAPP" ? ` · ${contact.phoneNumber}` : ""}` : "Loading contact…"}
          </Text>
        </View>
        {contact && channel === "WHATSAPP" ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Open phone dialer" accessibilityHint="Uses your device phone service, not WhatsApp Calling" hitSlop={8} onPress={() => void Linking.openURL(`tel:${contact.phoneNumber}`)} style={styles.headerButton}>
            <Ionicons color={colors.primary} name="call-outline" size={22} />
          </Pressable>
        ) : null}
      </View>

      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        {!online ? (
          <View style={[styles.offline, { backgroundColor: colors.warningSoft }]}>
            <Ionicons color={colors.warning} name="cloud-offline-outline" size={16} />
            <Text style={[styles.offlineText, { color: colors.warning }]}>Offline · unattempted drafts wait for connection; held drafts need review</Text>
          </View>
        ) : null}
        {error ? (
          <View style={[styles.error, { backgroundColor: colors.dangerSoft }]}>
            <Text style={[styles.errorText, { color: colors.danger }]}>{error}</Text>
            <Pressable accessibilityLabel="Dismiss error" onPress={() => setError(null)}>
              <Ionicons color={colors.danger} name="close" size={19} />
            </Pressable>
          </View>
        ) : null}

        {conversation && !capabilities.text && !loading && <View style={[styles.error, { backgroundColor: colors.warningSoft }]}>
          <Text accessibilityRole="alert" style={[styles.errorText, { color: colors.warning }]}>{!channelInfo(channel) ? "This conversation’s channel is not supported by this app. Replies are unavailable." : availability ? "This channel is disabled for this account. History is available; replies are unavailable." : "Channel availability has not been verified. Refresh before replying."}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Recheck channel availability" onPress={() => void load()}><Ionicons name="refresh" color={colors.warning} size={22} /></Pressable>
        </View>}

        {tenantId && userId && conversation && <OutboxReview key={`${tenantId}:${userId}:${conversationId}`} account={{ tenantId, userId }} conversationId={conversationId} online={online} onReview={load} />}

        {loading ? (
          <ConversationSkeleton label="Loading messages…" />
        ) : conversation ? (
          <View style={styles.flex}>
          <FlatList
            ref={listRef}
            onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
              const away = contentSize.height - layoutMeasurement.height - contentOffset.y > 160;
              const scrolledUp = contentOffset.y < lastOffset.current - 2;
              lastOffset.current = contentOffset.y;
              if (!away) nearEnd.current = true;
              else if (scrolledUp) nearEnd.current = false;
              const show = away && !nearEnd.current;
              if (show !== awayFromEnd) setAwayFromEnd(show);
              if (!away && unseen) setUnseen(0);
            }}
            scrollEventThrottle={64}
            // Long chats are measured in parts, so keep following until every part is in.
            onContentSizeChange={() => { if (nearEnd.current) listRef.current?.scrollToEnd({ animated: false }); }}
            contentContainerStyle={styles.messageList}
            data={conversation.messages}
            keyExtractor={(message) => message.id}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            ListHeaderComponent={olderCursor || olderError ? <View style={{ paddingBottom: 12, gap: 8 }}>
              {olderError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{olderError}</Text> : null}
              <Pressable accessibilityRole="button" accessibilityLabel={olderError ? "Retry older messages" : "Load older messages"} disabled={loadingOlder} onPress={() => void loadOlder()} style={{ padding: 12, alignItems: "center", backgroundColor: colors.primarySoft, borderRadius: 10 }}>
                {loadingOlder ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.primaryStrong }}>{olderError ? "Retry older messages" : "Load older messages"}</Text>}
              </Pressable>
            </View> : null}
            renderItem={({ item, index }) => {
              const outbound = item.direction === "OUTBOUND";
              const previous = conversation.messages[index - 1];
              const showDay = !previous || new Date(previous.createdAt).toDateString() !== new Date(item.createdAt).toDateString();
              const attachment = mediaUrl(item.mediaUrl);
              const statusColor = item.status === "FAILED" ? colors.danger : colors.textMuted;
              return (
                <Appear active={index === conversation.messages.length - 1 && new Date(item.createdAt).getTime() > openedAt}>
                  {showDay ? (
                    <View style={styles.dayRow}>
                      <Text style={[styles.dayChip, { color: colors.textMuted, backgroundColor: colors.elevated }]}>{messageDayLabel(item.createdAt)}</Text>
                    </View>
                  ) : null}
                  <View style={[styles.bubbleRow, outbound ? styles.outboundRow : styles.inboundRow]}>
                    <Pressable
                      accessibilityHint="Long press for reply and reactions"
                      delayLongPress={260}
                      onLongPress={() => {
                        setActionMessage(item);
                        void Haptics.selectionAsync();
                      }}
                      style={[
                        styles.bubble,
                        {
                          backgroundColor: outbound
                            ? item.status === "QUEUED" ? colors.surfaceMuted : colors.bubbleOutbound
                            : colors.bubbleInbound,
                        },
                      ]}
                    >
                      {item.replyTo ? (
                        <View style={[styles.quote, { backgroundColor: colors.surfaceMuted, borderLeftColor: colors.primary }]}>
                          <Text style={[styles.quoteAuthor, { color: colors.primary }]}>{item.replyTo.direction === "OUTBOUND" ? "You" : contact?.name}</Text>
                          <Text numberOfLines={2} style={[styles.quoteText, { color: colors.textMuted }]}>{quotedPreview(item.replyTo)}</Text>
                        </View>
                      ) : null}
                      {attachment && item.mediaType === "image" ? (
                        <Pressable accessibilityLabel="Open photo" onPress={() => setPreviewImage(attachment)}>
                          <Image source={{ uri: attachment }} style={styles.mediaImage} />
                        </Pressable>
                      ) : null}
                      {attachment && item.mediaType && item.mediaType !== "image" ? (
                        <Pressable onPress={() => void Linking.openURL(attachment)} style={[styles.fileCard, { backgroundColor: colors.surfaceMuted }]}>
                          <View style={[styles.fileIcon, { backgroundColor: colors.primarySoft }]}>
                            <Ionicons color={colors.primary} name={item.mediaType === "video" ? "play" : item.mediaType === "audio" ? "mic" : "document-text"} size={22} />
                          </View>
                          <View style={styles.fileCopy}>
                            <Text style={[styles.fileTitle, { color: colors.text }]}>{item.mediaType === "video" ? "Video" : item.mediaType === "audio" ? "Voice message" : "Document"}</Text>
                            <Text style={[styles.fileCaption, { color: colors.textMuted }]}>Tap to open</Text>
                          </View>
                        </Pressable>
                      ) : null}
                      {item.status === "HELD" && <Text style={{ color: colors.warning, fontWeight: "700" }}>Needs review · send unconfirmed</Text>}
                      {item.status === "SUBMITTING" && <Text style={{ color: colors.warning }}>Submitting · not yet confirmed</Text>}
                      {item.content ? <Text selectable style={[styles.message, { color: colors.text }]}>{item.content}</Text> : null}
                      <View style={styles.messageMeta}>
                        <Text style={[styles.time, { color: statusColor }]}>{formatTime(item.createdAt)}</Text>
                        {outbound ? <DeliveryStatus color={statusColor} status={item.status} /> : null}
                      </View>
                    </Pressable>
                    {item.reactions?.length ? (
                      <View style={[styles.reactionPill, { backgroundColor: colors.elevated, borderColor: colors.border }]}>
                        <Text style={styles.reactionText}>{item.reactions.map((reaction) => reaction.emoji).join(" ")}</Text>
                      </View>
                    ) : null}
                  </View>
                </Appear>
              );
            }}
            ListEmptyComponent={
              <View style={styles.center}>
                <View style={[styles.emptyIcon, { backgroundColor: colors.primarySoft }]}>
                  <Ionicons color={colors.primary} name="chatbubble-ellipses-outline" size={28} />
                </View>
                <Text style={[styles.loadingText, { color: colors.textMuted }]}>Send the first message in this chat.</Text>
              </View>
            }
            showsVerticalScrollIndicator={false}
          />
          {awayFromEnd && <Appear style={styles.latest}>
            <Pressable accessibilityRole="button" accessibilityLabel={unseen ? `Show ${unseen} new ${unseen === 1 ? "message" : "messages"}` : "Go to the latest message"} onPress={showLatest} style={({ pressed }) => [styles.latestButton, { backgroundColor: colors.elevated, borderColor: colors.border }, pressed && styles.disabled]}>
              {unseen > 0 && <Text style={[styles.latestText, { color: colors.primaryStrong }]}>{unseen} new</Text>}
              <Ionicons name="chevron-down" size={22} color={colors.primaryStrong} />
            </Pressable>
          </Appear>}
          </View>
        ) : null}

        {suggestions && conversation ? (
          <Appear style={[styles.suggestionPanel, { backgroundColor: colors.elevated, borderTopColor: colors.border }]}>
            <View style={styles.suggestionHeader}>
              <View style={styles.aiLabel}>
                <Ionicons color={colors.primary} name="sparkles" size={16} />
                <Text style={[styles.aiTitle, { color: colors.text }]}>Suggested replies</Text>
              </View>
              <Pressable accessibilityLabel="Close suggestions" onPress={() => setSuggestions(null)}>
                <Ionicons color={colors.textMuted} name="close" size={20} />
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.suggestionList}>
                {suggestions.map((suggestion) => (
                  <Pressable
                    key={suggestion}
                    onPress={() => { setDraft(suggestion); setSuggestions(null); inputRef.current?.focus(); }}
                    style={[styles.suggestion, { backgroundColor: colors.surfaceMuted }]}
                  >
                    <Text numberOfLines={3} style={[styles.suggestionText, { color: colors.text }]}>{suggestion}</Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          </Appear>
        ) : null}

        {attachmentsOpen ? (
          <Appear style={[styles.attachmentTray, { backgroundColor: colors.elevated, borderTopColor: colors.border }]}>
            <Text style={[styles.trayTitle, { color: colors.textMuted }]}>SHARE</Text>
            <View style={styles.attachmentActions}>
              {attachActions.map((item) => (
                <Pressable
                  key={item.icon}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: item.disabled }}
                  disabled={item.disabled}
                  onPress={() => void performAttachAction(item.action)}
                  style={[styles.attachmentAction, item.disabled && styles.disabled]}
                >
                  <View style={[styles.attachmentIcon, { backgroundColor: item.color }]}>
                    <Ionicons color="#FFFFFF" name={item.icon} size={24} />
                  </View>
                  <Text style={[styles.attachmentLabel, { color: colors.text }]}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
          </Appear>
        ) : null}

        {emojiOpen ? <ComposerEmojiTray onPick={(emoji) => setDraft((current) => appendEmoji(current, emoji))} /> : null}

        {replyingTo && conversation ? (
          <Appear style={[styles.replyBar, { backgroundColor: colors.elevated, borderLeftColor: colors.primary }]}>
            <View style={styles.replyCopy}>
              <Text style={[styles.replyAuthor, { color: colors.primary }]}>{replyingTo.direction === "OUTBOUND" ? "You" : contact?.name}</Text>
              <Text numberOfLines={1} style={[styles.replyText, { color: colors.textMuted }]}>{quotedPreview(replyingTo)}</Text>
            </View>
            <Pressable accessibilityLabel="Cancel reply" hitSlop={8} onPress={() => setReplyingTo(null)}>
              <Ionicons color={colors.textMuted} name="close" size={21} />
            </Pressable>
          </Appear>
        ) : null}

        <View style={[styles.composer, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
          <Pressable
            accessibilityLabel="Choose emoji"
            disabled={!capabilities.text}
            onPress={() => { setEmojiOpen((open) => !open); setAttachmentsOpen(false); }}
            style={styles.composerButton}
          >
            <Ionicons color={emojiOpen ? colors.primary : colors.textMuted} name={emojiOpen ? "close-circle" : "happy-outline"} size={25} />
          </Pressable>
          <View style={[styles.inputShell, { backgroundColor: colors.composer }]}>
            <TextInput
              ref={inputRef}
              accessibilityLabel="Message"
              editable={!sending && Boolean(conversation) && capabilities.text}
              multiline
              onChangeText={setDraft}
              onFocus={() => { setEmojiOpen(false); setAttachmentsOpen(false); }}
              placeholder="Message"
              placeholderTextColor={colors.textMuted}
              style={[styles.input, { color: colors.text }]}
              value={conversation ? draft : ""}
            />
            <Pressable accessibilityLabel="AI reply suggestions" disabled={suggesting || !conversation || !online || !capabilities.text} onPress={() => void getSuggestions()} style={styles.inputAction}>
              {suggesting ? <ActivityIndicator color={colors.primary} size="small" /> : <Ionicons color={colors.primary} name="sparkles-outline" size={19} />}
            </Pressable>
          </View>
          <Pressable
            accessibilityLabel="Attach"
            disabled={uploading || !conversation || !capabilities.image}
            onPress={() => { setAttachmentsOpen((open) => !open); setEmojiOpen(false); }}
            style={styles.composerButton}
          >
            {uploading ? <ActivityIndicator color={colors.primary} size="small" /> : <Ionicons color={attachmentsOpen ? colors.primary : colors.textMuted} name="attach" size={24} />}
          </Pressable>
          {canRecord ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Record voice message" disabled={!online || uploading || !conversation} onPress={() => openTool("voice")} style={[styles.sendButton, { backgroundColor: colors.primary }, (!online || !conversation) && styles.disabled]}>
              <Ionicons color={colors.onPrimary} name="mic" size={20} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              disabled={sending || uploading || !draft.trim() || !conversation || !capabilities.text}
              onPress={() => void sendText()}
              style={[styles.sendButton, { backgroundColor: colors.primary }, (!draft.trim() || !conversation || !capabilities.text) && styles.disabled]}
            >
              {sending ? <ActivityIndicator color={colors.onPrimary} size="small" /> : <Ionicons color={colors.onPrimary} name="send" size={19} />}
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>

      {tool === "template" && conversation && capabilities.templates ? (
        <InboxTemplateSheet
          conversationId={conversation.id}
          disabled={!online}
          sending={uploading}
          sendError={toolError}
          onClose={() => setTool(null)}
          onSend={(templateId, bodyParams) => void sendToolReply("reply", { templateId, bodyParams })}
        />
      ) : null}
      {tool === "voice" && conversation && capabilities.voice ? (
        <VoiceRecordingSheet
          disabled={!online}
          sending={uploading}
          sendError={toolError}
          onClose={() => setTool(null)}
          onSend={(uri) => void sendAttachment({ uri, fileName: "voice-message.m4a", mimeType: "audio/mp4", kind: "audio" })}
        />
      ) : null}
      <Modal animationType="fade" onRequestClose={() => { if (!uploading) setTool(null); }} transparent visible={tool === "location" && Boolean(conversation) && capabilities.location}>
        <View style={[styles.actionBackdrop, { backgroundColor: colors.overlay }]}>
          <View accessibilityViewIsModal style={[styles.actionSheet, styles.locationSheet, { backgroundColor: colors.elevated }]}>
            <View style={styles.suggestionHeader}>
              <Text accessibilityRole="header" style={[styles.locationTitle, { color: colors.text }]}>Current location</Text>
              <Pressable accessibilityLabel="Close location sharing" accessibilityRole="button" disabled={uploading} onPress={() => setTool(null)} style={styles.composerButton}>
                <Ionicons color={colors.textMuted} name="close" size={24} />
              </Pressable>
            </View>
            <Text style={[styles.locationDescription, { color: colors.textMuted }]}>
              {position ? `Pin ready: ${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}${position.accuracy ? ` · ±${Math.round(position.accuracy)} m` : ""}` : "Find your current position, then share it in this conversation as a single map pin."}
            </Text>
            {toolError ? <Text accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{toolError}</Text> : null}
            {position ? (
              <PrimaryButton busy={uploading} disabled={!online || uploading} icon="location" label="Send location pin" onPress={() => void sendToolReply("location", { latitude: position.latitude, longitude: position.longitude, name: "Current location" })} />
            ) : <PrimaryButton busy={uploading} disabled={!online || uploading} icon="locate" label="Get current location" onPress={() => void locate()} />}
          </View>
        </View>
      </Modal>

      <Modal animationType="fade" onRequestClose={() => setActionMessage(null)} transparent visible={Boolean(actionMessage && conversation)}>
        <Pressable onPress={() => setActionMessage(null)} style={[styles.actionBackdrop, { backgroundColor: colors.overlay }]}>
          <Pressable onPress={(event) => event.stopPropagation()} style={[styles.actionSheet, { backgroundColor: colors.elevated }]}>
            {capabilities.reactions && <View style={styles.reactionRow}>
              {REACTION_EMOJIS.map((emoji) => (
                <Pressable key={emoji} accessibilityLabel={`React ${emoji}`} onPress={() => actionMessage && void reactToMessage(actionMessage, emoji)} style={styles.quickReaction}>
                  <Text style={styles.quickReactionText}>{emoji}</Text>
                </Pressable>
              ))}
            </View>}
            {capabilities.quotedReply && <Pressable onPress={() => actionMessage && beginReply(actionMessage)} style={styles.sheetAction}>
              <Ionicons color={colors.text} name="arrow-undo-outline" size={21} />
              <Text style={[styles.sheetActionText, { color: colors.text }]}>Reply</Text>
            </Pressable>}
            {actionMessage?.content ? (
              <Pressable onPress={() => actionMessage && void copyMessage(actionMessage)} style={styles.sheetAction}>
                <Ionicons color={colors.text} name="copy-outline" size={21} />
                <Text style={[styles.sheetActionText, { color: colors.text }]}>Copy text</Text>
              </Pressable>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal animationType="fade" onRequestClose={() => setPreviewImage(null)} transparent visible={Boolean(previewImage && conversation)}>
        <View style={styles.imagePreview}>
          <Pressable accessibilityLabel="Close photo" onPress={() => setPreviewImage(null)} style={styles.imageClose}>
            <Ionicons color="#FFFFFF" name="close" size={28} />
          </Pressable>
          {previewImage ? <Image resizeMode="contain" source={{ uri: previewImage }} style={styles.fullImage} /> : null}
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  header: { minHeight: 64, paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 9 },
  headerButton: { width: 38, height: 42, alignItems: "center", justifyContent: "center" },
  contactCopy: { flex: 1 },
  contactName: { fontSize: 15, fontWeight: "900" },
  contactStatus: { fontSize: 10.5, marginTop: 2 },
  offline: { minHeight: 34, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingHorizontal: 12 },
  offlineText: { fontSize: 11, fontWeight: "800" },
  error: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 9 },
  errorText: { flex: 1, fontSize: 11, lineHeight: 16, fontWeight: "700" },
  center: { flex: 1, minHeight: 250, alignItems: "center", justifyContent: "center", gap: 10 },
  loadingText: { fontSize: 12, fontWeight: "700" },
  emptyIcon: { width: 58, height: 58, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  latest: { position: "absolute", right: 12, bottom: 12 },
  latestButton: { minWidth: 48, height: 48, borderRadius: 24, borderWidth: 1, paddingHorizontal: 12, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", ...shadow },
  latestText: { fontSize: 13, fontWeight: "800" },
  messageList: { flexGrow: 1, paddingHorizontal: 11, paddingTop: 8, paddingBottom: 18 },
  dayRow: { alignItems: "center", marginVertical: 8 },
  dayChip: { overflow: "hidden", borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 5, fontSize: 10, fontWeight: "800", ...shadow },
  bubbleRow: { marginVertical: 2, position: "relative" },
  inboundRow: { alignItems: "flex-start" },
  outboundRow: { alignItems: "flex-end" },
  bubble: { maxWidth: "84%", minWidth: 70, borderRadius: 13, paddingHorizontal: 9, paddingTop: 7, paddingBottom: 5, ...shadow },
  quote: { minWidth: 150, borderLeftWidth: 3, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 6, marginBottom: 6 },
  quoteAuthor: { fontSize: 10, fontWeight: "900", marginBottom: 2 },
  quoteText: { fontSize: 11, lineHeight: 15 },
  message: { fontSize: 15, lineHeight: 20 },
  messageMeta: { minHeight: 15, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 2, marginTop: 2 },
  time: { fontSize: 9.5, fontWeight: "600" },
  mediaImage: { width: 230, maxWidth: "100%", height: 178, borderRadius: 9, marginBottom: 6 },
  fileCard: { minWidth: 220, borderRadius: radius.sm, padding: 8, flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 5 },
  fileIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  fileCopy: { flex: 1 },
  fileTitle: { fontSize: 12, fontWeight: "900" },
  fileCaption: { fontSize: 9.5, marginTop: 2 },
  reactionPill: { marginTop: -3, marginHorizontal: 7, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 2, ...shadow },
  reactionText: { fontSize: 12 },
  suggestionPanel: { borderTopWidth: StyleSheet.hairlineWidth, padding: 9, gap: 7 },
  suggestionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 3 },
  aiLabel: { flexDirection: "row", alignItems: "center", gap: 6 },
  aiTitle: { fontSize: 11, fontWeight: "900" },
  suggestionList: { flexDirection: "row", gap: 8 },
  suggestion: { width: 210, borderRadius: radius.md, paddingHorizontal: 11, paddingVertical: 9 },
  suggestionText: { fontSize: 11, lineHeight: 16 },
  trayTitle: { fontSize: 9, fontWeight: "900", letterSpacing: 1, marginBottom: 7 },
  attachmentTray: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 18, paddingVertical: 12 },
  attachmentActions: { flexDirection: "row", flexWrap: "wrap", rowGap: 12 },
  attachmentAction: { width: "33.3333%", alignItems: "center", gap: 6 },
  attachmentIcon: { width: 52, height: 52, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  attachmentLabel: { fontSize: 10.5, fontWeight: "800", textAlign: "center" },
  replyBar: { minHeight: 56, marginHorizontal: 9, borderLeftWidth: 3, borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm, paddingHorizontal: 11, paddingVertical: 8, flexDirection: "row", alignItems: "center", gap: 10 },
  replyCopy: { flex: 1 },
  replyAuthor: { fontSize: 10.5, fontWeight: "900" },
  replyText: { fontSize: 11, marginTop: 2 },
  composer: { minHeight: 58, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 6, paddingVertical: 7, flexDirection: "row", alignItems: "flex-end", gap: 4 },
  composerButton: { width: 36, height: 42, alignItems: "center", justifyContent: "center" },
  inputShell: { flex: 1, minHeight: 42, maxHeight: 122, borderRadius: 21, paddingLeft: 13, paddingRight: 3, flexDirection: "row", alignItems: "flex-end" },
  input: { flex: 1, minHeight: 42, maxHeight: 118, paddingTop: 10, paddingBottom: 9, fontSize: 15 },
  inputAction: { width: 36, height: 42, alignItems: "center", justifyContent: "center" },
  sendButton: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.38 },
  actionBackdrop: { flex: 1, justifyContent: "flex-end", padding: 12 },
  actionSheet: { borderRadius: radius.xl, padding: 12, ...shadow },
  locationSheet: { gap: 10 },
  locationTitle: { fontSize: 20, fontWeight: "800" },
  locationDescription: { fontSize: 14, lineHeight: 19 },
  reactionRow: { minHeight: 58, flexDirection: "row", alignItems: "center", justifyContent: "space-around" },
  quickReaction: { width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" },
  quickReactionText: { fontSize: 27 },
  sheetDivider: { height: StyleSheet.hairlineWidth, marginVertical: 6 },
  sheetAction: { minHeight: 50, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", gap: 13 },
  sheetActionText: { fontSize: 14, fontWeight: "800" },
  imagePreview: { flex: 1, backgroundColor: "#050806", alignItems: "center", justifyContent: "center" },
  imageClose: { position: "absolute", zIndex: 2, top: 52, right: 18, width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  fullImage: { width: "100%", height: "82%" },
});
