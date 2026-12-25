import NetInfo from "@react-native-community/netinfo";
import { Platform } from "react-native";
import { API_BASE } from "./api";

/**
 * Ask our own API whether the phone is online. Android's built-in check calls a
 * Google address, so a VPN or office Wi-Fi that blocks it made a working
 * connection look offline and held replies back.
 */
export function configureConnectivity() {
  if (Platform.OS === "web") return;
  NetInfo.configure({
    useNativeReachability: false,
    reachabilityUrl: `${API_BASE}/health`,
    reachabilityMethod: "HEAD",
    reachabilityTest: async (response) => response.ok,
  });
}
