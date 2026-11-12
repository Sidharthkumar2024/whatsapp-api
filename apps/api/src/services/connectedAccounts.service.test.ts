import { beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIRMED_GOOGLE_PROVIDER, toSafeConnectedAccount, unlinkConnectedAccount } from "./connectedAccounts.service";
import { federatedPasswordHash } from "../lib/localPassword";

const account = vi.hoisted(() => ({ findFirst: vi.fn(), deleteMany: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { oAuthAccount: account } }));

describe("toSafeConnectedAccount", () => {
  it("maps fields and ISO-formats linkedAt", () => {
    const safe = toSafeConnectedAccount({
      id: "a1",
      provider: "google",
      email: "x@acme.com",
      name: "X",
      createdAt: new Date("2026-06-20T10:00:00.000Z"),
    });
    expect(safe).toEqual({
      id: "a1",
      provider: "google",
      email: "x@acme.com",
      name: "X",
      linkedAt: "2026-06-20T10:00:00.000Z",
      requiresReconnect: true,
    });
  });

  it("presents a confirmed connection as Google without a reconnection warning", () => {
    const safe = toSafeConnectedAccount({
      id: "a3", provider: "google_oidc", email: null, name: null, createdAt: new Date(0),
    });
    expect(safe.provider).toBe("google");
    expect(safe.requiresReconnect).toBeUndefined();
  });

  it("passes through null email/name", () => {
    const safe = toSafeConnectedAccount({
      id: "a2",
      provider: "google",
      email: null,
      name: null,
      createdAt: new Date(0),
    });
    expect(safe.email).toBeNull();
    expect(safe.name).toBeNull();
    expect(safe.linkedAt).toBe("1970-01-01T00:00:00.000Z");
  });
});

describe("unlinkConnectedAccount", () => {
  beforeEach(() => vi.resetAllMocks());

  it("protects a Google-created account until it has a local password", async () => {
    account.findFirst.mockResolvedValue({ provider: CONFIRMED_GOOGLE_PROVIDER, user: { password: federatedPasswordHash("random") } });
    await expect(unlinkConnectedAccount("user-1", "account-1")).rejects.toMatchObject({ statusCode: 409 });
    expect(account.deleteMany).not.toHaveBeenCalled();
    account.findFirst.mockResolvedValue({ provider: CONFIRMED_GOOGLE_PROVIDER, user: { password: "password-hash" } });
    account.deleteMany.mockResolvedValue({ count: 1 });
    await expect(unlinkConnectedAccount("user-1", "account-1")).resolves.toBe(true);
    expect(account.deleteMany).toHaveBeenCalledWith({ where: { id: "account-1", userId: "user-1" } });
  });

  it("returns missing for another user's account and never attempts deletion", async () => {
    account.findFirst.mockResolvedValue(null);
    await expect(unlinkConnectedAccount("user-1", "account-1")).resolves.toBe(false);
    expect(account.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "account-1", userId: "user-1" } }));
    expect(account.deleteMany).not.toHaveBeenCalled();
  });
});
