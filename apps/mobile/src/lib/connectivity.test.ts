import NetInfo from "@react-native-community/netinfo";
import { API_BASE } from "./api";
import { configureConnectivity } from "./connectivity";

jest.mock("@react-native-community/netinfo", () => ({ __esModule: true, default: { configure: jest.fn() } }));
jest.mock("./api", () => ({ API_BASE: "https://api.example.test" }));

it("checks the connection against our API instead of the phone's own test", async () => {
  configureConnectivity();
  const config = jest.mocked(NetInfo.configure).mock.calls[0][0];
  expect(config).toMatchObject({ useNativeReachability: false, reachabilityUrl: `${API_BASE}/health` });
  await expect(config.reachabilityTest?.({ ok: true } as Response)).resolves.toBe(true);
  await expect(config.reachabilityTest?.({ ok: false } as Response)).resolves.toBe(false);
});
