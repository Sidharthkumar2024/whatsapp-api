import AsyncStorage from "@react-native-async-storage/async-storage";
import { createElement, type ReactNode } from "react";
import { I18nManager } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import Index from "../../app/index";

type SwipeEnd = (event: { translationX: number; translationY: number }, succeeded: boolean) => void;

let mockSwipeEnd: SwipeEnd;
let mockUser: object | null = null;

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-router", () => ({ Redirect: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: ReactNode }) => children,
}));
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  default: { View: ({ children }: { children: ReactNode }) => children },
  FadeInUp: { duration: () => ({ reduceMotion: () => undefined }) },
  ReduceMotion: { System: "system" },
}));
jest.mock("react-native-gesture-handler", () => ({
  GestureDetector: ({ children }: { children: ReactNode }) => children,
  Gesture: {
    Pan: () => ({
      enabled: jest.fn().mockReturnThis(),
      activeOffsetX: jest.fn().mockReturnThis(),
      failOffsetY: jest.fn().mockReturnThis(),
      runOnJS: jest.fn().mockReturnThis(),
      onEnd(callback: SwipeEnd) { mockSwipeEnd = callback; return this; },
    }),
  },
}));
jest.mock("../components/ui", () => ({
  PrimaryButton: () => null,
}));
jest.mock("../store/auth", () => ({
  useAuth: (selector: (state: { user: object | null }) => unknown) => selector({ user: mockUser }),
}));
jest.mock("../theme", () => ({
  space: { sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { pill: 32, xl: 24 },
  usePalette: () => ({ background: "#fff", text: "#111" }),
}));

let screen: ReactTestRenderer;
const rtlDefault = I18nManager.isRTL;

async function openTour() {
  await act(async () => {
    screen = create(createElement(Index));
  });
}

function swipe(translationX: number, translationY = 0, succeeded = true) {
  act(() => mockSwipeEnd({ translationX, translationY }, succeeded));
}

const step = (number: number) => screen.root.findAllByProps({ accessibilityLabel: `Step ${number} of 3` });

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = null;
  Object.defineProperty(I18nManager, "isRTL", { configurable: true, value: false });
  jest.mocked(AsyncStorage.getItem).mockImplementation(async (key) => key.endsWith("v2") ? "1" : null);
  jest.mocked(AsyncStorage.setItem).mockResolvedValue(undefined);
});

afterEach(() => {
  act(() => screen?.unmount());
  Object.defineProperty(I18nManager, "isRTL", { configurable: true, value: rtlDefault });
});

it("moves one page per horizontal swipe without finishing at either edge", async () => {
  await openTour();
  expect(step(1).length).toBeGreaterThan(0);
  swipe(70);
  expect(step(1).length).toBeGreaterThan(0);
  swipe(-130);
  expect(step(2).length).toBeGreaterThan(0);
  swipe(-70);
  swipe(-70);
  expect(step(3).length).toBeGreaterThan(0);
  swipe(70);
  expect(step(2).length).toBeGreaterThan(0);
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
});

it("keeps the current step for vertical, short, and cancelled gestures", async () => {
  await openTour();
  swipe(-48, 85);
  swipe(-25);
  swipe(-70, 0, false);
  expect(step(1).length).toBeGreaterThan(0);
});

it("mirrors forward gestures in RTL and keeps accessibility navigation", async () => {
  Object.defineProperty(I18nManager, "isRTL", { configurable: true, value: true });
  await openTour();
  swipe(63);
  expect(step(2).length).toBeGreaterThan(0);
  const nav = step(2).find(({ props }) => typeof props.onAccessibilityAction === "function");
  expect(nav).toBeDefined();
  act(() => nav?.props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } }));
  expect(step(3).length).toBeGreaterThan(0);
});

it("shows the updated tour once and keeps an existing session on completion", async () => {
  mockUser = { id: "existing-user" };
  await openTour();
  expect(AsyncStorage.getItem).toHaveBeenCalledWith("nexadly_inbox_welcome_completed_v3");
  swipe(-60);
  swipe(-60);
  const finish = screen.root.findAllByProps({ accessibilityLabel: "Get started" })
    .find(({ props }) => typeof props.onPress === "function");
  expect(finish).toBeDefined();
  await act(async () => finish?.props.onPress());
  expect(AsyncStorage.setItem).toHaveBeenCalledWith("nexadly_inbox_welcome_completed_v3", "1");
  expect(screen.root.findAllByProps({ href: "/(tabs)/inbox" }).length).toBeGreaterThan(0);
});
