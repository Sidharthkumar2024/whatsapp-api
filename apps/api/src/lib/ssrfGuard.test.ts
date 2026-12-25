import { beforeEach, describe, it, expect, vi } from "vitest";
import { assertSafeOutboundUrl, resolvePublicWebhookDestination } from "./ssrfGuard";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup }));

describe("assertSafeOutboundUrl", () => {
  it("allows public https URLs with literal IP", async () => {
    const url = await assertSafeOutboundUrl("https://93.184.216.34/hook");
    expect(url.hostname).toBe("93.184.216.34");
  });

  it("rejects localhost", async () => {
    await expect(assertSafeOutboundUrl("http://localhost:3000/hook")).rejects.toThrow(
      /not allowed/i,
    );
  });

  it("rejects private IPv4 literals", async () => {
    await expect(assertSafeOutboundUrl("http://192.168.1.1/hook")).rejects.toThrow(
      /private/i,
    );
  });

  it("rejects file scheme", async () => {
    await expect(assertSafeOutboundUrl("file:///etc/passwd")).rejects.toThrow(/http/i);
  });
});

describe("resolvePublicWebhookDestination", () => {
  beforeEach(() => lookup.mockReset());

  it("ignores a made-up NAT64 address but still checks the site's own", async () => {
    const nat64 = { address: "64:ff9b::a00:1", family: 6 };
    lookup.mockResolvedValue([nat64, { address: "93.184.216.34", family: 4 }]);
    const { lookup: pinned } = await resolvePublicWebhookDestination("https://example.com/hook");
    const used = await new Promise((resolve) => pinned("example.com", { all: true }, (_error, found) => resolve(found)));
    expect(used).toEqual([{ address: "93.184.216.34", family: 4 }]);

    lookup.mockResolvedValue([nat64, { address: "10.0.0.1", family: 4 }]);
    await expect(resolvePublicWebhookDestination("https://example.com/hook")).rejects.toThrow(/public/);
    lookup.mockResolvedValue([nat64]);
    await expect(resolvePublicWebhookDestination("https://example.com/hook")).rejects.toThrow(/public/);
  });

  it.each([
    "https://localhost./hook",
    "https://sub.localhost./hook",
    "https://metadata.google.internal./hook",
    "https://2130706433/hook",
    "https://0x7f000001/hook",
    "https://169.254.169.254/hook",
    "https://100.100.100.200/hook",
    "https://10.0.0.2/hook",
    "https://[0:0:0:0:0:0:0:1]/hook",
    "https://[::ffff:127.0.0.1]/hook",
    "https://[::ffff:7f00:1]/hook",
    "https://[fea0::1]/hook",
    "https://[fd00::1]/hook",
    "https://[64:ff9b::a00:1]/hook",
    "https://[2002:a00:1::1]/hook",
    "http://93.184.216.34/hook",
    "https://user:password@93.184.216.34/hook",
  ])("rejects an unsafe URL without DNS: %s", async (url) => {
    await expect(resolvePublicWebhookDestination(url)).rejects.toMatchObject({ statusCode: 400 });
    expect(lookup).not.toHaveBeenCalled();
  });

  it.each([
    { address: "93.184.216.34", url: "https://93.184.216.34/hook" },
    { address: "[2606:4700::1111]", url: "https://[2606:4700::1111]:8443/hook" },
  ])("allows a public IP literal: $address", async ({ address, url }) => {
    const destination = await resolvePublicWebhookDestination(url);
    expect(destination.url.hostname).toBe(address);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("rejects a public hostname with a mixed public/private address set", async () => {
    lookup.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "fd00::1", family: 6 },
    ]);
    await expect(resolvePublicWebhookDestination("https://receiver.example.test/hook")).rejects.toThrow(/only to public IP/);
  });

  it("fails closed when the host has no DNS addresses", async () => {
    lookup.mockResolvedValue([]);
    await expect(resolvePublicWebhookDestination("https://missing.example.test/hook")).rejects.toThrow(/could not be verified/);
  });
});
