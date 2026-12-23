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
let mockMetaSocialPublicEnabled = true;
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
jest.mock("./metaPublicAvailability", () => ({ isMetaSocialPublicEnabled: () => mockMetaSocialPublicEnabled }));
jest.mock("./api", () => ({
  API_BASE: "https://api.example.test", api: { get: jest.fn(), getPage: jest.fn(), post: jest.fn(), postOnce: jest.fn() }, uploadMobileMedia: jest.fn(),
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
jest.mock("../components/ui", () => ({ Avatar: () => null, PrimaryButton: () => null, SurfaceSheen: () => null }));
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
  mockMetaSocialPublicEnabled = true;
  mockUser = { id: "user", tenantId: "tenant", role: "AGENT", name: "Agent", email: "agent@example.test" };
  mockSession = 1; mockFocused = undefined; mockBlur = undefined; mockSubscriptions = new Map();
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? readiness : path.includes("?") ? [row("INSTAGRAM")] : row("INSTAGRAM"));
  jest.mocked(api.getPage).mockImplementation(async path => ({ data: await api.get<never[]>(path), nextCursor: null, hasMore: false }));
  jest.mocked(api.post).mockResolvedValue({});
});
afterEach(() => { act(() => screen?.unmount()); });

it("hides deferred Meta channel choices while preserving saved social history and WhatsApp", async () => {
  mockMetaSocialPublicEnabled = false;
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability"
    ? { ...readiness, channels: { ...readiness.channels, FACEBOOK: true } }
    : [{ ...row("WHATSAPP", "WhatsApp customer"), id: "whatsapp" }, { ...row("INSTAGRAM", "Saved Instagram chat"), id: "instagram" }, { ...row("FACEBOOK", "Saved Messenger chat"), id: "facebook" }]);
  await open(Inbox);
  await act(async () => control("Choose Inbox channel").props.onPress());
  const pickerText = screen.root.findByProps({ accessibilityViewIsModal: true }).findAll(() => true)
    .flatMap(node => node.children.filter(child => typeof child === "string")).join("\n");
  expect(pickerText).toContain("WhatsApp");
  expect(pickerText).toContain("Website chat");
  expect(pickerText).not.toContain("Instagram");
  expect(pickerText).not.toContain("Messenger");
  expect(text()).toContain("WhatsApp customer");
  expect(text()).toContain("Saved Instagram chat");
  expect(text()).toContain("Saved Messenger chat");
  expect(api.post).not.toHaveBeenCalled();
});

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

it("keeps supported native chats available when a newer server enables Telegram", async () => {
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? { ...readiness, channels: { ...readiness.channels, TELEGRAM: true } } : [row("INSTAGRAM", "Supported customer"), { ...row("TELEGRAM", "Unsupported native channel"), id: "telegram" }]);
  await open(Inbox);
  expect(text()).toContain("Supported customer");
  expect(text()).not.toContain("Unsupported native channel");
  expect(text()).not.toContain("Channel availability could not be verified");
});

it("debounces search and fetches unread matches before the100-chat limit with Agent scope intact", async () => {
  jest.useFakeTimers();
  try {
    jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? readiness : [{ ...row("INSTAGRAM", "Server matched an older reply"), unreadCount: 1 }]);
    await open(Inbox);
    act(() => screen.root.findByProps({ accessibilityLabel: "Search chats" }).props.onChangeText("search beyond the first page"));
    expect(jest.mocked(api.get).mock.calls.some(([path]) => path.includes("q="))).toBe(false);
    await act(async () => { jest.advanceTimersByTime(300); });
    await act(async () => control("Show unread chats").props.onPress());
    const paths = jest.mocked(api.get).mock.calls.map(([path]) => path).filter(path => path.startsWith("/api/v1/conversations?"));
    const query = new URL(paths.at(-1)!, "https://local.example").searchParams;
    expect(query.get("q")).toBe("search beyond the first page"); expect(query.get("unreadOnly")).toBe("true");
    expect(query.get("assignedToMe")).toBe("true"); expect(query.get("limit")).toBe("100");
    expect(text()).toContain("Server matched an older reply");
    expect(api.post).not.toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});

it("does not replace the current search when the previous server query resolves late", async () => {
  jest.useFakeTimers();
  try {
    let finish!: (value: unknown) => void;
    jest.mocked(api.get).mockImplementation(path => {
      if (path === "/api/v1/channel-availability") return Promise.resolve(readiness);
      const search = new URL(path, "https://local.example").searchParams.get("q");
      return search === "old" ? new Promise(resolve => { finish = resolve; }) : Promise.resolve([row("INSTAGRAM", search === "new" ? "Current search result" : "Initial chat")]);
    });
    await open(Inbox);
    const input = screen.root.findByProps({ accessibilityLabel: "Search chats" });
    act(() => input.props.onChangeText("old")); await act(async () => { jest.advanceTimersByTime(300); });
    act(() => input.props.onChangeText("new")); await act(async () => { jest.advanceTimersByTime(300); });
    expect(text()).toContain("Current search result");
    await act(async () => finish([row("INSTAGRAM", "Stale private result")]));
    expect(text()).toContain("Current search result"); expect(text()).not.toContain("Stale private result");
  } finally { jest.useRealTimers(); }
});

it("advances an unsupported-only native page without calling the supported Inbox clear", async () => {
  jest.mocked(api.getPage).mockResolvedValueOnce({ data: Array.from({ length: 100 }, (_, index) => ({ ...row("TELEGRAM"), id: `unsupported-${index}` })), nextCursor: "opaque-one", hasMore: true })
    .mockResolvedValueOnce({ data: [row("INSTAGRAM", "Supported next page")], nextCursor: null, hasMore: false });
  await open(Inbox);
  expect(text()).toContain("More chats are available"); expect(text()).not.toContain("Your inbox is clear");
  await act(async () => control("Load more chats").props.onPress());
  expect(text()).toContain("Supported next page");
  expect(new URL(jest.mocked(api.getPage).mock.calls.at(-1)![0], "https://local.example").searchParams.get("cursor")).toBe("opaque-one");
});

it("appends cursor pages once, retains query/unread/Agent scope and removes overlapping chats", async () => {
  jest.useFakeTimers();
  try {
    const first = { ...row("INSTAGRAM", "First result"), unreadCount: 1 };
    jest.mocked(api.getPage).mockResolvedValue({ data: [first], nextCursor: "opaque+/cursor", hasMore: true });
    await open(Inbox);
    act(() => screen.root.findByProps({ accessibilityLabel: "Search chats" }).props.onChangeText("customer"));
    await act(async () => { jest.advanceTimersByTime(300); });
    await act(async () => control("Show unread chats").props.onPress());
    let finish!: (value: Awaited<ReturnType<typeof api.getPage>>) => void;
    jest.mocked(api.getPage).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const more = control("Load more chats").props.onPress;
    await act(async () => { more(); more(); });
    expect(jest.mocked(api.getPage).mock.calls.filter(([path]) => path.includes("cursor="))).toHaveLength(1);
    const params = new URL(jest.mocked(api.getPage).mock.calls.at(-1)![0], "https://local.example").searchParams;
    expect(params.get("cursor")).toBe("opaque+/cursor"); expect(params.get("q")).toBe("customer"); expect(params.get("unreadOnly")).toBe("true"); expect(params.get("assignedToMe")).toBe("true");
    await act(async () => finish({ data: [first, { ...first, id: "second", contact: { ...first.contact, name: "Second result" } }], nextCursor: null, hasMore: false }));
    const list = screen.root.findAll(node => Array.isArray(node.props.data) && node.props.keyExtractor).at(-1)!;
    expect(list.props.data.map((item: { id: string }) => item.id)).toEqual(["conversation", "second"]);
    expect(text()).toContain("Second result"); expect(api.post).not.toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});

it("retains the loaded list on a page failure and retries the same opaque cursor", async () => {
  jest.mocked(api.getPage).mockResolvedValueOnce({ data: [row("INSTAGRAM", "Retained chat")], nextCursor: "next", hasMore: true }).mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ data: [{ ...row("WEBCHAT", "Recovered chat"), id: "second" }], nextCursor: null, hasMore: false });
  await open(Inbox);
  await act(async () => control("Load more chats").props.onPress());
  expect(text()).toContain("Retained chat"); expect(text()).not.toContain("Chats could not load");
  await act(async () => control("Retry loading more chats").props.onPress());
  expect(text()).toContain("Retained chat"); expect(text()).toContain("Recovered chat");
  expect(jest.mocked(api.getPage).mock.calls.slice(1).map(([path]) => new URL(path, "https://local.example").searchParams.get("cursor"))).toEqual(["next", "next"]);
});

it("ignores a late cursor page after changing the current unread filter", async () => {
  let finish!: (value: Awaited<ReturnType<typeof api.getPage>>) => void;
  jest.mocked(api.getPage).mockResolvedValueOnce({ data: [row("INSTAGRAM")], nextCursor: "next", hasMore: true })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ data: [{ ...row("INSTAGRAM", "Current unread"), unreadCount: 1 }], nextCursor: null, hasMore: false });
  await open(Inbox);
  await act(async () => control("Load more chats").props.onPress());
  await act(async () => control("Show unread chats").props.onPress());
  await act(async () => finish({ data: [{ ...row("INSTAGRAM", "Stale page"), id: "old-page", unreadCount: 1 }], nextCursor: null, hasMore: false }));
  expect(text()).toContain("Current unread"); expect(text()).not.toContain("Stale page");
});

const message = (id: string, date: string, content: string) => ({ id, direction: "INBOUND" as const, createdAt: date, content });
it("prepends older history, deduplicates overlap and retains the unsent draft and oldest cursor after refresh", async () => {
  const recent = message("recent", "2026-12-05T02:00:00Z", "Recent message");
  const earlier = message("earlier", "2026-12-05T01:00:00Z", "Older message");
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? readiness : path.includes("/messages?") ? { messages: [earlier, recent], olderMessagesCursor: "oldest" } : { ...row("INSTAGRAM"), messages: [recent], olderMessagesCursor: "opaque-before" });
  await open(Conversation);
  const input = screen.root.findByProps({ accessibilityLabel: "Message" });
  act(() => input.props.onChangeText("Keep this unsent draft"));
  await act(async () => control("Load older messages").props.onPress());
  let list = screen.root.findAll(node => Array.isArray(node.props.data) && node.props.keyExtractor).at(-1)!;
  expect(list.props.data.map((item: { id: string }) => item.id)).toEqual(["earlier", "recent"]);
  // VirtualizedList offsets the visible item index past the rendered header.
  expect(list.props.maintainVisibleContentPosition).toEqual({ minIndexForVisible: 1 });
  expect(screen.root.findByProps({ accessibilityLabel: "Message" }).props.value).toBe("Keep this unsent draft");
  const callback = [...mockSubscriptions.get("conversation:updated")!][0];
  await act(async () => callback({ conversationId: "conversation" }));
  await act(async () => control("Load older messages").props.onPress());
  expect(jest.mocked(api.get).mock.calls.at(-1)![0]).toContain("before=oldest");
  list = screen.root.findAll(node => Array.isArray(node.props.data) && node.props.keyExtractor).at(-1)!;
  expect(list.props.data.map((item: { id: string }) => item.id)).toEqual(["earlier", "recent"]);
  expect(api.post).not.toHaveBeenCalledWith(expect.stringContaining("/messages"), expect.anything());
});

it("keeps thread and draft after an older-page error, then retries without sending", async () => {
  const latest = message("recent", "2026-12-05T02:00:00Z", "Retained message");
  let attempts = 0;
  jest.mocked(api.get).mockImplementation(async path => {
    if (path === "/api/v1/channel-availability") return readiness;
    if (path.includes("/messages?")) { if (++attempts === 1) throw new Error("offline"); return { messages: [message("older", "2026-12-05T01:00:00Z", "Recovered history")], olderMessagesCursor: null }; }
    return { ...row("INSTAGRAM"), messages: [latest], olderMessagesCursor: "old" };
  });
  await open(Conversation);
  act(() => screen.root.findByProps({ accessibilityLabel: "Message" }).props.onChangeText("Unsent"));
  await act(async () => control("Load older messages").props.onPress());
  expect(text()).toContain("Retained message");
  await act(async () => control("Retry older messages").props.onPress());
  expect(text()).toContain("Recovered history"); expect(screen.root.findByProps({ accessibilityLabel: "Message" }).props.value).toBe("Unsent");
  expect(screen.root.findAllByProps({ accessibilityLabel: "Load older messages" })).toHaveLength(0);
});

it("discards late older messages after leaving the account", async () => {
  let finish!: (value: unknown) => void;
  jest.mocked(api.get).mockImplementation(path => path === "/api/v1/channel-availability" ? Promise.resolve(readiness) : path.includes("/messages?") ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ ...row("INSTAGRAM"), messages: [], olderMessagesCursor: "old" }));
  await open(Conversation);
  await act(async () => control("Load older messages").props.onPress());
  mockUser = { ...mockUser!, id: "new-user", tenantId: "new-tenant" }; mockSession += 1;
  jest.mocked(api.get).mockImplementation(async path => path === "/api/v1/channel-availability" ? readiness : row("INSTAGRAM", "New owner"));
  await act(async () => screen.update(createElement(Conversation)));
  await act(async () => finish({ messages: [message("old", "2026-12-05T01:00:00Z", "Private old history")], olderMessagesCursor: null }));
  expect(text()).not.toContain("Private old history"); expect(text()).toContain("New owner");
});

it("does not append a stale page after returning to a different account", async () => {
  let finish!: (value: Awaited<ReturnType<typeof api.getPage>>) => void;
  jest.mocked(api.getPage).mockResolvedValueOnce({ data: [row("INSTAGRAM")], nextCursor: "old-page", hasMore: true })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ data: [row("INSTAGRAM", "New account chat")], nextCursor: null, hasMore: false });
  await open(Inbox);
  await act(async () => control("Load more chats").props.onPress());
  mockUser = { ...mockUser!, id: "new-user", tenantId: "new-tenant" }; mockSession += 1;
  await act(async () => screen.update(createElement(Inbox)));
  await act(async () => finish({ data: [{ ...row("INSTAGRAM", "Previous account page"), id: "private-old" }], nextCursor: null, hasMore: false }));
  expect(text()).toContain("New account chat"); expect(text()).not.toContain("Previous account page");
});

it("holds a nonadvancing cursor instead of looping or losing loaded chats", async () => {
  jest.mocked(api.getPage).mockResolvedValueOnce({ data: [row("INSTAGRAM", "Retained")], nextCursor: "same", hasMore: true })
    .mockResolvedValueOnce({ data: [{ ...row("INSTAGRAM", "Must not append"), id: "invalid" }], nextCursor: "same", hasMore: true });
  await open(Inbox);
  await act(async () => control("Load more chats").props.onPress());
  expect(text()).toContain("did not advance"); expect(text()).toContain("Retained"); expect(text()).not.toContain("Must not append");
  expect(control("Retry loading more chats")).toBeDefined();
});

it("rejects an older history response superseded by a fresh thread read", async () => {
  let finish!: (value: unknown) => void;
  jest.mocked(api.get).mockImplementation(path => path === "/api/v1/channel-availability" ? Promise.resolve(readiness) : path.includes("/messages?") ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ ...row("INSTAGRAM"), messages: [message("new", "2026-12-05T02:00:00Z", "Fresh current message")], olderMessagesCursor: "old" }));
  await open(Conversation);
  await act(async () => control("Load older messages").props.onPress());
  const callback = [...mockSubscriptions.get("conversation:updated")!][0];
  await act(async () => callback({ conversationId: "conversation" }));
  await act(async () => finish({ messages: [message("stale", "2026-12-05T01:00:00Z", "Superseded history")], olderMessagesCursor: null }));
  expect(text()).toContain("Fresh current message"); expect(text()).not.toContain("Superseded history");
  expect(control("Load older messages").props.disabled).toBe(false);
});
