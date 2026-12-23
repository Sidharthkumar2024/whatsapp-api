import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Linking } from "react-native";
import Workspace from "../../app/(tabs)/workspace";

let mockUser = { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" };
let mockMetaSocialPublicEnabled = true;
jest.mock("./metaPublicAvailability", () => ({ isMetaSocialPublicEnabled: () => mockMetaSocialPublicEnabled }));
jest.mock("expo-router", () => ({ useRouter: () => ({ canGoBack: () => false, back: jest.fn(), replace: jest.fn() }) }));
jest.mock("./api", () => ({ API_BASE: "https://api.nexadly.com", authSession: { generation: () => 1 } }));
jest.mock("./appBrand", () => ({ PARTNER_APP_BRAND: null }));
jest.mock("../store/auth", () => ({ useAuth: Object.assign((selector: (state: unknown) => unknown) => selector({ user: mockUser }), { getState: () => ({ user: mockUser }) }) }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: ({ children }: { children: unknown }) => children }));
jest.mock("../components/ui", () => ({ Card: ({ children }: { children: unknown }) => children, Screen: ({ children }: { children: unknown }) => children, PageHeader: () => null, IconButton: () => null }));
jest.mock("../theme", () => ({ space: { xs: 4, md: 16 }, usePalette: () => ({ background: "white", surface: "white", text: "black", textMuted: "gray", primaryStrong: "green", border: "gray", danger: "red" }) }));
let screen: ReactTestRenderer;
beforeEach(() => { jest.clearAllMocks(); mockMetaSocialPublicEnabled = true; mockUser = { ...mockUser, id: "owner", role: "BUSINESS_ADMIN" }; jest.spyOn(Linking, "openURL").mockResolvedValue(true); });
afterEach(() => { act(() => screen?.unmount()); jest.restoreAllMocks(); });
it("omits the deferred Instagram entry while preserving customer workspace and independent tools", async () => {
  mockMetaSocialPublicEnabled = false;
  await act(async () => { screen = create(createElement(Workspace)); });
  expect(screen.root.findAllByProps({ accessibilityLabel: "Open Instagram chatbot in browser" })).toHaveLength(0);
  for (const title of ["Customer workspace", "SMS marketing", "Email marketing", "YouTube", "Learn Hub"]) {
    expect(screen.root.findAllByProps({ accessibilityLabel: `Open ${title} in browser` }).length).toBeGreaterThan(0);
  }
  expect(Linking.openURL).not.toHaveBeenCalled();
});
it("opens a role-appropriate browser page without native credentials and explains the separate sign-in", async () => {
  await act(async () => { screen = create(createElement(Workspace)); });
  const text = screen.root.findAll(() => true).flatMap(node => node.children.filter(child => typeof child === "string")).join("\n");
  expect(text).toContain("These are web tools, not native editors.");
  const control = screen.root.findAllByProps({ accessibilityLabel: "Open SMS marketing in browser" }).find(node => typeof node.props.onPress === "function")!;
  await act(async () => control.props.onPress());
  expect(Linking.openURL).toHaveBeenCalledWith("https://whatsapp.nexadly.com/sms");
});
it("removes manager tools for an Agent and never opens an old account's link callback", async () => {
  await act(async () => { screen = create(createElement(Workspace)); });
  const oldControl = screen.root.findAllByProps({ accessibilityLabel: "Open SMS marketing in browser" }).find(node => typeof node.props.onPress === "function")!;
  const oldPress = oldControl.props.onPress;
  mockUser = { ...mockUser, id: "agent", role: "AGENT" };
  await act(async () => screen.update(createElement(Workspace)));
  expect(screen.root.findAllByProps({ accessibilityLabel: "Open SMS marketing in browser" })).toHaveLength(0);
  expect(screen.root.findAllByProps({ accessibilityLabel: "Open Learn Hub in browser" }).length).toBeGreaterThan(0);
  await act(async () => oldPress());
  expect(Linking.openURL).not.toHaveBeenCalled();
});
