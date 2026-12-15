import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import History from "../../app/(tabs)/whatsapp-call-history";
import { callRequest } from "./callAccount";
import { callingPlatform } from "./callingPlatform";

let mockUser: { id: string; tenantId: string; role: string } | null = { id: "agent", tenantId: "workspace", role: "AGENT" };
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ canGoBack: () => false, back: jest.fn(), replace: jest.fn(), push: mockPush }), useFocusEffect: (callback: () => (() => void) | void) => { const React = jest.requireActual<typeof import("react")>("react"); React.useEffect(callback, [callback]); } }));
jest.mock("../store/auth", () => ({ useAuth: Object.assign((selector: (x: unknown) => unknown) => selector({ user: mockUser }), { getState: () => ({ user: mockUser }) }) }));
jest.mock("./api", () => ({ api: {}, tokenStore: {}, refreshAccessToken: jest.fn() }));
jest.mock("./callAccount", () => ({ ...jest.requireActual<typeof import("./callAccount")>("./callAccount"), callRequest: jest.fn() }));
jest.mock("./callingPlatform", () => ({ callingPlatform: jest.fn() }));
jest.mock("@nexaflow/shared", () => jest.requireActual("../../../../packages/shared/src/whatsappCallingHistory"));
jest.mock("../components/ui", () => ({ Screen: ({ children }: { children: unknown }) => children, Card: ({ children }: { children: unknown }) => children, PageHeader: () => null, IconButton: () => null, Badge: ({ label }: { label: string }) => jest.requireActual<typeof import("react")>("react").createElement("span", {}, label), PrimaryButton: ({ label, ...props }: { label: string }) => jest.requireActual<typeof import("react")>("react").createElement("button", props, label) }));
jest.mock("../theme", () => ({ radius: { md: 12 }, space: { sm: 8, md: 12 }, usePalette: () => ({ text: "black", textMuted: "gray", primary: "green" }) }));

const fixture = { calls: [{ id: "call-demo", numberId: "number-demo", caller: "Demo caller", status: "ENDED", createdAt: "2026-12-15T00:00:00Z", connectedAt: "2026-12-15T00:00:01Z", endedAt: "2026-12-15T00:01:01Z", durationSeconds: 60, endReason: "provider_terminated", conversationId: "chat-demo", agent: { id: "agent", name: "Demo agent" }, number: { id: "number-demo", label: "Demo support line", phone: "+12025550123" } }], numbers: [{ id: "number-demo", label: "Demo support line" }], page: 1, pageSize: 15, total: 1, totalPages: 1 };
let screen: ReactTestRenderer;
const text = () => screen.root.findAll(() => true).flatMap(x => x.children.filter(x => typeof x === "string")).join("\n");
const open = async () => { await act(async () => { screen = create(createElement(History)); }); };
const button = (label: string) => screen.root.findAllByType("button").find(x => x.children.includes(label))!;
beforeEach(() => {
  jest.clearAllMocks(); mockUser = { id: "agent", tenantId: "workspace", role: "AGENT" };
  jest.mocked(callRequest).mockImplementation(async (_account, _valid, _method, path) => path.endsWith("/discovery") ? { enabled: true } as never : fixture as never);
});
afterEach(() => { if (screen) act(() => screen.unmount()); });

it("does not request records or audio after discovery denies calling access", async () => {
  jest.mocked(callRequest).mockResolvedValueOnce({ enabled: false }); await open();
  expect(text()).toContain("Calling is unavailable"); expect(callRequest).toHaveBeenCalledTimes(1); expect(callingPlatform).not.toHaveBeenCalled();
});
it("reads scoped history with no audio action and opens only its linked conversation", async () => {
  await open(); expect(text()).toContain("Demo caller"); expect(text()).toContain("Answered"); expect(text()).toContain("1:00");
  expect(jest.mocked(callRequest).mock.calls.every(args => args[2] === "get")).toBe(true); expect(callingPlatform).not.toHaveBeenCalled();
  await act(async () => button("Open chat").props.onPress());
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/conversations/[id]", params: { id: "chat-demo" } });
});
it("rejects malformed dates locally before another history request", async () => {
  await open(); const count = jest.mocked(callRequest).mock.calls.length;
  await act(async () => screen.root.findAllByProps({ accessibilityLabel: "From date, YYYY-MM-DD" })[0].props.onChangeText("2026-02-30"));
  await act(async () => button("Apply filters").props.onPress());
  expect(text()).toContain("valid calendar date"); expect(callRequest).toHaveBeenCalledTimes(count);
});
it("sends selected calendar bounds and filters to server history", async () => {
  await open();
  await act(async () => {
    screen.root.findAllByProps({ accessibilityLabel: "From date, YYYY-MM-DD" })[0].props.onChangeText("2026-12-15");
    screen.root.findAllByProps({ accessibilityLabel: "To date, YYYY-MM-DD" })[0].props.onChangeText("2026-12-15");
  });
  await act(async () => button("Apply filters").props.onPress());
  const path = jest.mocked(callRequest).mock.calls.at(-1)![3];
  expect(path).toContain("/history?"); expect(path).toContain("from="); expect(path).toContain("to=");
  expect(jest.mocked(callRequest).mock.calls.every(args => args[2] === "get")).toBe(true);
});
it("drops a previous workspace's late history response", async () => {
  let resolve!: (value: unknown) => void;
  jest.mocked(callRequest).mockResolvedValueOnce({ enabled: true }).mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValueOnce({ enabled: false });
  await open(); mockUser = { id: "other-agent", tenantId: "other-workspace", role: "AGENT" };
  await act(async () => screen.update(createElement(History)));
  await act(async () => resolve(fixture));
  expect(text()).not.toContain("Demo caller"); expect(text()).toContain("Calling is unavailable"); expect(callingPlatform).not.toHaveBeenCalled();
});
