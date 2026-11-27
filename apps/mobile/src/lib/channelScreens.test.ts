import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import Inbox from "../../app/(tabs)/inbox";
import Conversation from "../../app/conversations/[id]";
import { api, uploadMobileMedia } from "./api";
import * as ImagePicker from "expo-image-picker";

let mockUser: { id: string; tenantId: string; role: string; name: string; email: string } | null;
let mockSession = 1;
let mockFocused: (() => void | (() => void)) | undefined;
let mockBlur: (() => void) | undefined;
let mockSubscriptions: Map<string, Set<(event: unknown) => void>>;
const readiness = { channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: false, WEBCHAT: true, TELEGRAM: false }, updatedAt: null };
const row = (channel: string | undefined, name = "Current customer") => ({ id: "conversation", channel, isActive: true, labels: [], contact: { id: "contact", name, phoneNumber: "+12025550101" }, messages: [], lastMessageAt: null });

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ id: "conversation" }),
  useFocusEffect: (callback: () => void | (() => void)) => {
    const React = jest.requireActual<typeof import("react")>("react");
    React.useEffect(() => {
      mockFocused = callback;
      mockBlur = callback() || undefined;
      return () => { mockBlur?.(); };
    }, [callback]);
  },
}));
jest.mock("./api", () => ({
  API_BASE: "https://api.example.test", api: { get: jest.fn(), post: jest.fn(), postOnce: jest.fn() }, uploadMobileMedia: jest.fn(),
  authSession: { generation: () => mockSession },
  ApiClientError: class extends Error { code: string; status: number; constructor(code: string, status: number, message: string) { super(message); this.code = code; this.status = status; } },
}));
jest.mock("../store/auth", () => ({ useAuth: Object.assign((selector: (state: unknown) => unknown) => selector({ user: mockUser, signOut: jest.fn() }), { getState: () => ({ user: mockUser, hydrating: false, signingIn: false }) }) }));
jest.mock("./socket", () => ({ subscribe: (event: string, callback: (event: unknown) => void) => {
  const callbacks = mockSubscriptions.get(event) ?? new Set();
  callbacks.add(callback); mockSubscriptions.set(event, callbacks);
  return () => callbacks.delete(callback);
} }));
jest.mock("./outbox", () => ({ listQueuedMessages: jest.fn(async () => []), queueTextMessage: jest.fn(), flushQueuedMessages: jest.fn(async () => undefined), subscribeOutbox: jest.fn(() => () => undefined) }));
jest.mock("@react-native-community/netinfo", () => ({ __esModule: true, default: { addEventListener: jest.fn(() => () => undefined), fetch: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })) } }));
jest.mock("@react-native-async-storage/async-storage", () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined) }));
jest.mock("expo-image-picker", () => ({ requestCameraPermissionsAsync: jest.fn(), requestMediaLibraryPermissionsAsync: jest.fn(), launchCameraAsync: jest.fn(), launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-location", () => ({ requestForegroundPermissionsAsync: jest.fn() }));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-haptics", () => ({ impactAsync: jest.fn(), notificationAsync: jest.fn(), selectionAsync: jest.fn(), NotificationFeedbackType: {}, ImpactFeedbackStyle: {} }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: ({ children }: { children: unknown }) => children }));
jest.mock("../components/ui", () => ({ Avatar: () => null, PrimaryButton: () => null }));
jest.mock("../components/ComposerEmojiTray", () => ({ ComposerEmojiTray: () => null }));
jest.mock("../components/InboxTemplateSheet", () => ({ InboxTemplateSheet: () => null }));
jest.mock("../components/OutboxReview", () => ({ OutboxReview: () => null }));
jest.mock("../components/VoiceRecordingSheet", () => ({ VoiceRecordingSheet: () => null }));
jest.mock("../theme", () => ({ radius: {}, shadow: {}, usePalette: () => ({ background: "white", surface: "white", text: "black" }) }));

let screen: ReactTestRenderer;
const text = () => screen.root.findAll(() => true).flatMap(node => node.children.filter(child => typeof child === "string")).join("\n");
function control(label: string) {
  const result = screen.root.findAllByProps({ accessibilityLabel: label }).find(node => typeof node.props.onPress === "function");
  if (!result) throw new Error(`Missing control ${label}`);
  return result;
}
async function open(kind: typeof Inbox | typeof Conversation) { await act(async () => { screen = create(createElement(kind)); }); }

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: "user", tenantId: "tenant", role: "AGENT", name: "Agent", email: "agent@example.test" };
  mockSession = 1; mockFocused = undefined; mockBlur = undefined; mockSubscriptions = new Map();
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? readiness : path.includes("?") ? [row("INSTAGRAM")] : row("INSTAGRAM"));
  jest.mocked(api.post).mockResolvedValue({});
});
afterEach(() => { act(() => screen?.unmount()); });

it("does not fetch Inbox rows before valid availability and fails closed for malformed responses", async () => {
  let finish!: (value: unknown) => void;
  jest.mocked(api.get).mockImplementation(path => path === "/api/v1/channel-availability" ? new Promise(resolve => { finish = resolve; }) : Promise.resolve([row("INSTAGRAM")]));
  await open(Inbox);
  expect(api.get).toHaveBeenCalledTimes(1);
  await act(async () => finish({ channels: {} }));
  expect(api.get).toHaveBeenCalledTimes(1);
  expect(control("Choose Inbox channel").props.disabled).toBe(true);
  expect(text()).toContain("Channel availability could not be verified");
});

it("filters unknown, missing and disabled Inbox channels instead of treating them as WhatsApp", async () => {
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? readiness : [row(undefined, "Unknown legacy"), { ...row("FACEBOOK", "Disabled customer"), id: "disabled" }, { ...row("TELEGRAM", "Unsupported customer"), id: "unsupported" }, row("INSTAGRAM", "Allowed customer")]);
  await open(Inbox);
  expect(text()).toContain("Allowed customer");
  for (const name of ["Unknown legacy", "Disabled customer", "Unsupported customer"]) expect(text()).not.toContain(name);
  expect(jest.mocked(api.get).mock.calls.some(([path]) => path.includes("assignedToMe=true"))).toBe(true);
});

it("clears the old Inbox and rejects a late response after an account switch", async () => {
  let finish!: (value: unknown) => void;
  jest.mocked(api.get).mockImplementation(path => path === "/api/v1/channel-availability" ? Promise.resolve(readiness) : new Promise(resolve => { finish = resolve; }));
  await open(Inbox);
  mockUser = { ...mockUser!, id: "other-user", tenantId: "other-tenant" }; mockSession += 1;
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? readiness : [row("INSTAGRAM", "New account customer")]);
  await act(async () => screen.update(createElement(Inbox)));
  await act(async () => finish([row("INSTAGRAM", "Previous private customer")]));
  expect(text()).toContain("New account customer");
  expect(text()).not.toContain("Previous private customer");
});

it("ignores late realtime callbacks while blurred and refreshes availability on return", async () => {
  await open(Inbox);
  const callback = [...mockSubscriptions.get("message:received")!][0];
  act(() => mockBlur?.());
  const calls = jest.mocked(api.get).mock.calls.length;
  await act(async () => callback({}));
  expect(api.get).toHaveBeenCalledTimes(calls);
  await act(async () => { mockBlur = mockFocused?.() || undefined; });
  expect(jest.mocked(api.get).mock.calls.filter(([path]) => path === "/api/v1/channel-availability")).toHaveLength(2);
});

it("disables all reply actions when a saved conversation channel is globally disabled", async () => {
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? { ...readiness, channels: { ...readiness.channels, INSTAGRAM: false } } : row("INSTAGRAM"));
  await open(Conversation);
  expect(control("AI reply suggestions").props.disabled).toBe(true);
  expect(control("Attach").props.disabled).toBe(true);
  expect(control("Send message").props.disabled).toBe(true);
  await act(async () => control("AI reply suggestions").props.onPress());
  expect(api.post).not.toHaveBeenCalledWith(expect.stringContaining("ai-reply-suggest"), expect.anything());
  expect(uploadMobileMedia).not.toHaveBeenCalled();
  expect(text()).toContain("This channel is disabled");
});

it("cannot reopen a stale camera result in a later account", async () => {
  let finish!: (value: Awaited<ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>>) => void;
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await open(Conversation);
  act(() => control("Attach").props.onPress());
  const camera = screen.root.findAll(node => node.props.children === "Camera")[0];
  let target = camera.parent;
  while (target && typeof target.props.onPress !== "function") target = target.parent;
  await act(async () => { void target!.props.onPress(); });
  expect(ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
  mockUser = { ...mockUser!, id: "other-user" }; mockSession += 1;
  await act(async () => screen.update(createElement(Conversation)));
  await act(async () => finish({ granted: true, status: "granted", canAskAgain: true, expires: "never" } as Awaited<ReturnType<typeof ImagePicker.requestCameraPermissionsAsync>>));
  expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  expect(uploadMobileMedia).not.toHaveBeenCalled();
});

it("drops AI output from an earlier focus visit and leaves the current editor usable", async () => {
  let finish!: (value: unknown) => void;
  jest.mocked(api.post).mockImplementation(path => path.endsWith("ai-reply-suggest") ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({}));
  await open(Conversation);
  await act(async () => { void control("AI reply suggestions").props.onPress(); });
  act(() => mockBlur?.());
  await act(async () => { mockBlur = mockFocused?.() || undefined; });
  await act(async () => finish({ suggestions: ["Earlier private suggestion"] }));
  expect(text()).not.toContain("Earlier private suggestion");
  expect(control("AI reply suggestions").props.disabled).toBe(false);
});

it("keeps the newest conversation snapshot when an older initial read finishes later", async () => {
  let finish!: (value: unknown) => void;
  let details = 0;
  jest.mocked(api.get).mockImplementation(path => {
    if (path === "/api/v1/channel-availability") return Promise.resolve(readiness);
    details += 1;
    return details === 1 ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(row("INSTAGRAM", "Newest contact"));
  });
  await open(Conversation);
  const refresh = [...mockSubscriptions.get("conversation:updated")!][0];
  await act(async () => refresh({ conversationId: "conversation" }));
  await act(async () => finish(row("INSTAGRAM", "Stale initial contact")));
  expect(text()).toContain("Newest contact");
  expect(text()).not.toContain("Stale initial contact");
});

it("shows history for an unknown channel without any actionable composer tools", async () => {
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? readiness : row("TELEGRAM"));
  await open(Conversation);
  expect(text()).toContain("channel is not supported");
  expect(control("Attach").props.disabled).toBe(true);
  expect(control("Send message").props.disabled).toBe(true);
  expect(control("AI reply suggestions").props.disabled).toBe(true);
});
