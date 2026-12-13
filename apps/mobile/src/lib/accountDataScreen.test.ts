import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Linking } from "react-native";
import AccountData from "../../app/(tabs)/account-data";

let mockUser: { id: string; tenantId: string; role: string; name: string; email: string } | null;
let mockGeneration = 1;
let mockPartnerBrand: { portalOrigin: string } | null = null;
jest.mock("expo-router", () => ({ useRouter: () => ({ canGoBack: () => false, back: jest.fn(), replace: jest.fn() }) }));
jest.mock("./api", () => ({ API_BASE: "https://api.nexadly.com", authSession: { generation: () => mockGeneration } }));
jest.mock("./appBrand", () => ({ get PARTNER_APP_BRAND() { return mockPartnerBrand; } }));
jest.mock("../store/auth", () => ({ useAuth: Object.assign((selector: (state: unknown) => unknown) => selector({ user: mockUser }), { getState: () => ({ user: mockUser }) }) }));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: ({ children }: { children: unknown }) => children }));
jest.mock("../components/ui", () => ({ Card: ({ children }: { children: unknown }) => children, Screen: ({ children }: { children: unknown }) => children, PageHeader: () => null, IconButton: () => null }));
jest.mock("../theme", () => ({ space: { xs: 4, md: 16 }, usePalette: () => ({ background: "white", surface: "white", text: "black", textMuted: "gray", primaryStrong: "green", border: "gray", danger: "red" }) }));

let screen: ReactTestRenderer;
const previousWebOrigin = process.env.EXPO_PUBLIC_WEB_URL;
beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.EXPO_PUBLIC_WEB_URL;
  mockPartnerBrand = null;
  mockGeneration = 1;
  mockUser = { id: "agent", tenantId: "workspace", role: "AGENT", name: "Agent", email: "agent@example.test" };
  jest.spyOn(Linking, "openURL").mockResolvedValue(true);
});
afterEach(() => { act(() => screen?.unmount()); jest.restoreAllMocks(); });
afterAll(() => {
  if (previousWebOrigin === undefined) delete process.env.EXPO_PUBLIC_WEB_URL;
  else process.env.EXPO_PUBLIC_WEB_URL = previousWebOrigin;
});
function link(title: string) {
  return screen.root.findAllByProps({ accessibilityLabel: `Open ${title} in browser` }).find(node => typeof node.props.onPress === "function")!;
}
function text() {
  return screen.root.findAll(() => true).flatMap(node => node.children.filter(child => typeof child === "string")).join("\n");
}

it("lets an Agent request deletion and review privacy without sending account or session data", async () => {
  await act(async () => { screen = create(createElement(AccountData)); });
  expect(Linking.openURL).not.toHaveBeenCalled();
  expect(text()).toContain("Opening it does not delete anything.");
  await act(async () => link("Request account and data deletion").props.onPress());
  expect(Linking.openURL).toHaveBeenLastCalledWith("https://whatsapp.nexadly.com/data-deletion");
  await act(async () => link("Privacy policy").props.onPress());
  expect(Linking.openURL).toHaveBeenLastCalledWith("https://whatsapp.nexadly.com/privacy-policy");
});
it("keeps a verified partner origin and rejects a credential-bearing override", async () => {
  mockPartnerBrand = { portalOrigin: "https://customers.partner.example" };
  process.env.EXPO_PUBLIC_WEB_URL = "https://token:secret@untrusted.example";
  await act(async () => { screen = create(createElement(AccountData)); });
  await act(async () => link("Request account and data deletion").props.onPress());
  expect(Linking.openURL).toHaveBeenCalledWith("https://customers.partner.example/data-deletion");
});
it("does not open a stale account's callback after the operator switches accounts", async () => {
  await act(async () => { screen = create(createElement(AccountData)); });
  const oldPress = link("Request account and data deletion").props.onPress;
  mockUser = { ...mockUser!, id: "other-agent", tenantId: "other-workspace" };
  await act(async () => screen.update(createElement(AccountData)));
  await act(async () => oldPress());
  expect(Linking.openURL).not.toHaveBeenCalled();
});
it("shows a recoverable browser error without claiming a deletion request was submitted", async () => {
  jest.mocked(Linking.openURL).mockRejectedValue(new Error("Browser unavailable"));
  await act(async () => { screen = create(createElement(AccountData)); });
  await act(async () => link("Request account and data deletion").props.onPress());
  expect(text()).toContain("Could not open the browser. Please try again.");
  expect(text()).toContain("Opening it does not delete anything.");
});
it("does not display the signed-in account screen after sign-out", async () => {
  mockUser = null;
  await act(async () => { screen = create(createElement(AccountData)); });
  expect(screen.toJSON()).toBeNull();
  expect(Linking.openURL).not.toHaveBeenCalled();
});
