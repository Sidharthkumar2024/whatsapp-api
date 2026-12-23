import { beforeEach, expect, it, vi } from "vitest";
import { decryptToken } from "../lib/tokenCrypto";

const mocks = vi.hoisted(() => ({ find: vi.fn(), create: vi.fn(), update: vi.fn(), channel: vi.fn(), capacity: vi.fn(), lock: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { $transaction: async (callback: (tx: unknown) => unknown) => callback({ socialAccount: { findFirst: mocks.find, create: mocks.create, update: mocks.update } }) } }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: mocks.channel }));
vi.mock("./planConnectionLimits.service", () => ({ assertNativeConnectionCapacity: mocks.capacity }));
vi.mock("./planEntitlements.service", () => ({ lockPlanConnectionTenant: mocks.lock }));
import { connectAccount } from "./social.service";

const at = new Date("2026-12-10T00:00:00Z");
beforeEach(() => {
  vi.resetAllMocks();
  mocks.find.mockResolvedValue(null);
  mocks.create.mockImplementation(async ({ data }) => ({ ...data, id: "manual-account", createdAt: at, updatedAt: at }));
});

it.each(["FACEBOOK", "INSTAGRAM"])("retains %s manual token connection with existing tenant and plan guards", async platform => {
  const result = await connectAccount("tenant-a", { platform, handle: "our-business", externalId: "101", accessToken: "manual-secret" });
  expect(result).toMatchObject({ id: "manual-account", platform, externalId: "101", hasToken: true });
  expect(JSON.stringify(result)).not.toMatch(/manual-secret|accessToken|enc:/);
  const stored = mocks.create.mock.calls[0][0].data;
  expect(stored).toMatchObject({ tenantId: "tenant-a", platform, handle: "our-business", externalId: "101" });
  expect(decryptToken(stored.accessToken)).toBe("manual-secret");
  expect(mocks.find).toHaveBeenCalledWith({ where: { tenantId: "tenant-a", platform, handle: "our-business" } });
  expect(mocks.channel).toHaveBeenCalledWith(platform, "tenant-a");
  expect(mocks.capacity).toHaveBeenCalledWith(expect.any(Object), "tenant-a", platform, expect.objectContaining({ store: "SOCIAL", accountId: "101" }));
});
