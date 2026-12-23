import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import Calling from "../../app/(tabs)/whatsapp-calling";
import { callRequest } from "./callAccount";
import { callingPlatform } from "./callingPlatform";
let mockUser: { id: string; tenantId: string; role: string } | null = { id: "agent", tenantId: "workspace", role: "AGENT" };
let mockNative = true;
jest.mock("expo-router", () => ({ useRouter: () => ({ canGoBack: () => false, back: jest.fn(), replace: jest.fn() }), useFocusEffect: (callback: () => (() => void) | void) => { const React = jest.requireActual<typeof import("react")>("react"); React.useEffect(callback, [callback]); } }));
jest.mock("../store/auth", () => ({ useAuth: Object.assign((selector: (x: unknown) => unknown) => selector({ user: mockUser }), { getState: () => ({ user: mockUser }) }) }));
jest.mock("./api", () => ({ api: {}, tokenStore: {}, refreshAccessToken: jest.fn() }));
jest.mock("./callAccount", () => ({ ...jest.requireActual<typeof import("./callAccount")>("./callAccount"), callRequest: jest.fn() }));
jest.mock("./callingPlatform", () => ({ nativeCallingSupported: () => mockNative, callingPlatform: jest.fn() }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: ({ children }: { children: unknown }) => children }));
jest.mock("../components/ui", () => ({ Screen: ({ children }: { children: unknown }) => children, Card: ({ children }: { children: unknown }) => children, PageHeader: () => null, IconButton: () => null, PrimaryButton: ({ label, ...props }: { label: string }) => jest.requireActual<typeof import("react")>("react").createElement("button", props, label) }));
jest.mock("../theme", () => ({ space: { sm: 8, md: 12 }, usePalette: () => ({ text: "black", textMuted: "gray", primary: "green" }) }));
let screen: ReactTestRenderer;
const text = () => screen.root.findAll(() => true).flatMap(x => x.children.filter(x => typeof x === "string")).join("\n");
const open = async () => { await act(async () => { screen = create(createElement(Calling)); }); };
beforeEach(() => { jest.clearAllMocks(); mockNative = true; mockUser = { id: "agent", tenantId: "workspace", role: "AGENT" }; });
afterEach(() => { if (screen) act(() => screen.unmount()); });
it("keeps disabled accounts informative without listing calls or requesting audio", async () => {
  jest.mocked(callRequest).mockResolvedValueOnce({ enabled: false }); await open();
  expect(text()).toContain("Coming soon for this account or device"); expect(callRequest).toHaveBeenCalledTimes(1); expect(callingPlatform).not.toHaveBeenCalled();
});
it("requires scoped numbers and does not manufacture an Answer or outgoing control", async () => {
  jest.mocked(callRequest).mockResolvedValueOnce({ enabled: true }).mockResolvedValueOnce({ numbers: [], calls: [] }); await open();
  expect(text()).toContain("No WhatsApp number is available"); expect(text()).toContain("Outgoing WhatsApp calls · Coming soon"); expect(callingPlatform).not.toHaveBeenCalled();
});
it("labels a scoped incoming rollout Beta without claiming Meta approval or background ringing", async () => {
  jest.mocked(callRequest).mockResolvedValueOnce({ enabled: true }).mockResolvedValueOnce({ numbers: [{ id: "own-number" }], calls: [] }); await open();
  expect(text()).toContain("Incoming calls · Beta"); expect(text()).toContain("not an approval confirmation"); expect(text()).toContain("does not provide background ringing");
  expect(jest.mocked(callRequest).mock.calls.every(args => args[2] === "get")).toBe(true); expect(callingPlatform).not.toHaveBeenCalled();
});
it("does not offer native call audio in the browser or an unsupported build", async () => {
  mockNative = false; jest.mocked(callRequest).mockResolvedValueOnce({ enabled: true }).mockResolvedValueOnce({ numbers: [{ id: "own-number" }], calls: [] }); await open();
  expect(text()).toContain("Native call audio is unavailable"); expect(text()).toContain("Coming soon for this account or device"); expect(callingPlatform).not.toHaveBeenCalled();
});
it("fails closed on a discovery error and supports a read-only retry", async () => {
  jest.mocked(callRequest).mockRejectedValueOnce(new Error("offline")); await open(); expect(text()).toContain("Availability not verified");
  jest.mocked(callRequest).mockResolvedValueOnce({ enabled: false }); const retry = screen.root.findAllByType("button").find(x => x.children.includes("Recheck availability"))!;
  await act(async () => retry.props.onPress()); expect(text()).toContain("Calling is not enabled for your account"); expect(callingPlatform).not.toHaveBeenCalled();
});
it("does not inspect calls for a non-calling role", async () => {
  mockUser = { ...mockUser!, role: "SUPER_ADMIN" }; await open(); expect(text()).toContain("Calling access restricted"); expect(callRequest).not.toHaveBeenCalled();
});
it("ignores a previous workspace's late discovery after account switching", async () => {
  let resolve!: (x: unknown) => void; jest.mocked(callRequest).mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValueOnce({ enabled: false });
  await open(); mockUser = { id: "other-agent", tenantId: "other-workspace", role: "AGENT" }; await act(async () => screen.update(createElement(Calling)));
  await act(async () => resolve({ enabled: true })); expect(callRequest).toHaveBeenCalledTimes(2); expect(text()).toContain("Calling is not enabled for your account"); expect(callingPlatform).not.toHaveBeenCalled();
});
