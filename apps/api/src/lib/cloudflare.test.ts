import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCustomHostname, getCustomHostname } from "./cloudflare";

const hostname = "www.customer.example";
const row = { id: "ch-1", hostname, status: "pending", ssl: { status: "active" } };
const request = vi.fn();

beforeEach(() => {
  request.mockReset();
  vi.stubGlobal("fetch", request);
  vi.stubEnv("CLOUDFLARE_API_TOKEN", " fixture-token ");
  vi.stubEnv("CLOUDFLARE_ZONE_ID", " fixture-zone ");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Cloudflare custom hostname", () => {
  it("keeps the hostname activation status separate from its SSL state", async () => {
    request.mockResolvedValue(Response.json({ success: true, result: [{ ...row, hostname: "customer.example" }, row] }));
    expect(await getCustomHostname(hostname)).toEqual({ id: "ch-1", hostname, hostnameStatus: "pending", sslStatus: "active" });
    expect(request).toHaveBeenCalledWith(
      `https://api.cloudflare.com/client/v4/zones/fixture-zone/custom_hostnames?hostname=${hostname}`,
      expect.objectContaining({ redirect: "error", signal: expect.any(AbortSignal) }),
    );
  });

  it("keeps missing hostname status pending and rejects a mismatched creation response", async () => {
    const { status: _status, ...withoutStatus } = row;
    request.mockResolvedValueOnce(Response.json({ success: true, result: withoutStatus }));
    expect(await createCustomHostname(hostname)).toEqual({ id: "ch-1", hostname, hostnameStatus: "pending", sslStatus: "active" });
    request.mockResolvedValueOnce(Response.json({ success: true, result: { ...row, hostname: "customer.example" } }));
    await expect(createCustomHostname(hostname)).rejects.toThrow("did not confirm the requested custom hostname");
  });
});
