import { describe, expect, it } from "vitest";
import { deviceLabel, geoFromRequest, hashDeviceToken, maskIp, parseUserAgent } from "./signInSecurity.service";

const req = (headers: Record<string, string>) => ({ get: (name: string) => headers[name.toLowerCase()] });

describe("sign-in details", () => {
  it("reads browser and OS from common user agents", () => {
    expect(parseUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15")).toEqual({ browser: "Safari", os: "macOS" });
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0")).toEqual({ browser: "Edge", os: "Windows" });
    expect(parseUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36")).toEqual({ browser: "Chrome", os: "Android" });
    expect(parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1")).toEqual({ browser: "Chrome", os: "iOS" });
    expect(parseUserAgent("curl/8.4.0")).toEqual({ browser: "Command line", os: null });
    expect(parseUserAgent(null)).toEqual({ browser: null, os: null });
    expect(deviceLabel("Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0")).toBe("Firefox on Linux");
  });

  it("only trusts geo headers when the hosting proxy is configured to set them", () => {
    const r = req({ "cf-ipcity": "Pune", "cf-ipcountry": "IN" });
    expect(geoFromRequest(r, false)).toEqual({ city: null, country: null });
    expect(geoFromRequest(r, true)).toEqual({ city: "Pune", country: "IN" });
    expect(geoFromRequest(req({ "x-vercel-ip-city": "New%20Delhi", "x-vercel-ip-country": "IN" }), true)).toEqual({ city: "New Delhi", country: "IN" });
  });

  it("masks addresses", () => {
    expect(maskIp("203.0.113.42")).toBe("203.0.113.x");
    expect(maskIp("::ffff:198.51.100.7")).toBe("198.51.100.x");
    expect(maskIp("2001:db8:85a3:0:0:8a2e:370:7334")).toBe("2001:db8:85a3:…");
    expect(maskIp(null)).toBeNull();
  });

  it("stores only a hash of the device token", () => {
    expect(hashDeviceToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
