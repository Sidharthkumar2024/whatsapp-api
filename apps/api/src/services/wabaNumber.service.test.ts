import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  wabaFindUnique: vi.fn(),
  wabaFindFirst: vi.fn(),
  wabaFindMany: vi.fn(),
  wabaCreate: vi.fn(),
  wabaUpdate: vi.fn(),
  subscriptionFindFirst: vi.fn(),
  transaction: vi.fn(),
  tenantFindFirst: vi.fn(),
  tenantFindUnique: vi.fn(),
  verifyPhone: vi.fn(),
  encryptToken: vi.fn((s: string) => `enc(${s})`),
  decryptTokenIfNeeded: vi.fn((s: string) => (s?.startsWith("enc(") ? s.slice(4, -1) : s)),
}));

vi.mock("@nexaflow/db", () => {
  const prisma = {
    $transaction: mocks.transaction,
    wabaNumber: {
      findUnique: mocks.wabaFindUnique,
      findFirst: mocks.wabaFindFirst,
      findMany: mocks.wabaFindMany,
      create: mocks.wabaCreate,
      update: mocks.wabaUpdate,
    },
    tenant: { findUnique: mocks.tenantFindUnique, findFirst: mocks.tenantFindFirst },
    subscription: { findFirst: mocks.subscriptionFindFirst },
  };
  return { prisma };
});
vi.mock("../lib/tokenCrypto", () => ({
  encryptToken: mocks.encryptToken,
  decryptTokenIfNeeded: mocks.decryptTokenIfNeeded,
}));
vi.mock("./whatsapp/metaPhoneAccess", () => ({ verifyMetaWhatsAppPhone: mocks.verifyPhone }));

import {
  addNumber,
  resolveSendIdentity,
  updateNumber,
} from "./wabaNumber.service";
import { stampVerifiedMetaBusinessId } from "../lib/metaDirectBilling";

beforeEach(async () => {
  Object.values(mocks).forEach((m) => {
    if (typeof m === "function" && "mockReset" in m) (m as ReturnType<typeof vi.fn>).mockReset();
  });
  mocks.encryptToken.mockImplementation((s: string) => `enc(${s})`);
  mocks.decryptTokenIfNeeded.mockImplementation((s: string) =>
    s?.startsWith("enc(") ? s.slice(4, -1) : s,
  );
  const { prisma } = await import("@nexaflow/db");
  mocks.transaction.mockImplementation((callback) => callback(prisma));
  mocks.subscriptionFindFirst.mockResolvedValue(null);
  mocks.wabaFindMany.mockResolvedValue([]);
});

describe("resolveSendIdentity", () => {
  it("returns null when the conversation has no bound number", async () => {
    const result = await resolveSendIdentity("t1", null);
    expect(result).toBeNull();
    expect(mocks.wabaFindFirst).not.toHaveBeenCalled();
  });

  it("uses the number's own token when present", async () => {
    mocks.wabaFindFirst.mockResolvedValue({
      phoneNumberId: "PN-2",
      accessToken: "enc(secret2)",
      isPrimary: false,
    });
    const result = await resolveSendIdentity("t1", "wn2");
    expect(result).toEqual({ phoneNumberId: "PN-2", accessToken: "secret2" });
    expect(mocks.tenantFindUnique).not.toHaveBeenCalled();
  });

  it("uses the verified connection token for the direct Meta primary", async () => {
    mocks.wabaFindFirst.mockResolvedValue({
      phoneNumberId: "PN-1",
      accessToken: "enc(staleMirrorToken)",
      isPrimary: true,
      status: "ACTIVE",
    });
    mocks.tenantFindUnique.mockResolvedValue({
      metaBusinessId: stampVerifiedMetaBusinessId("1234"),
      wabaPhoneNumber: "PN-1",
      wabaAccessToken: "enc(primaryToken)",
    });

    await expect(resolveSendIdentity("t1", "wn1")).resolves.toEqual({
      phoneNumberId: "PN-1",
      accessToken: "primaryToken",
    });
  });

  it("refuses to reroute a conversation bound to a disabled sender", async () => {
    mocks.wabaFindFirst.mockResolvedValue({ phoneNumberId: "PN-1", status: "DISABLED" });
    await expect(resolveSendIdentity("t1", "wn1")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.tenantFindUnique).not.toHaveBeenCalled();
  });

  it("falls back to the tenant primary token when the number has none", async () => {
    mocks.wabaFindFirst.mockResolvedValue({
      phoneNumberId: "PN-3",
      accessToken: null,
      isPrimary: false,
    });
    mocks.tenantFindUnique.mockResolvedValue({ wabaAccessToken: "enc(primaryTok)" });
    const result = await resolveSendIdentity("t1", "wn3");
    expect(result).toEqual({ phoneNumberId: "PN-3", accessToken: "primaryTok" });
  });

  it("returns null when neither the number nor the tenant has a usable token", async () => {
    mocks.wabaFindFirst.mockResolvedValue({
      phoneNumberId: "PN-4",
      accessToken: null,
      isPrimary: false,
    });
    mocks.tenantFindUnique.mockResolvedValue({ wabaAccessToken: null });
    const result = await resolveSendIdentity("t1", "wn4");
    expect(result).toBeNull();
  });
});

describe("addNumber", () => {
  it("rejects a phone_number_id already registered on the platform", async () => {
    mocks.wabaFindUnique.mockResolvedValue({ tenantId: "other", phoneNumberId: "PN-X" });
    await expect(
      addNumber("t1", { phoneNumberId: "PN-X" }),
    ).rejects.toThrow(/already registered/);
  });

  it("rejects adding the tenant's own primary as an extra", async () => {
    mocks.wabaFindUnique.mockResolvedValue(null);
    mocks.tenantFindUnique.mockResolvedValue({ wabaPhoneNumber: "PN-PRIMARY" });
    await expect(
      addNumber("t1", { phoneNumberId: "PN-PRIMARY" }),
    ).rejects.toThrow(/primary number/);
  });

  it("encrypts the token and creates a non-primary number", async () => {
    mocks.wabaFindUnique.mockResolvedValue(null);
    mocks.tenantFindUnique.mockResolvedValue({ wabaPhoneNumber: "PN-PRIMARY" });
    mocks.verifyPhone.mockResolvedValue({ id: "PN-9" });
    mocks.wabaCreate.mockResolvedValue({
      id: "wn9",
      phoneNumberId: "PN-9",
      displayPhoneNumber: "+15550009",
      label: "Sales",
      wabaId: null,
      isPrimary: false,
      status: "ACTIVE",
      accessToken: "enc(tok9)",
      createdAt: new Date("2026-01-01"),
    });
    const view = await addNumber("t1", {
      phoneNumberId: "PN-9",
      displayPhoneNumber: "+15550009",
      label: "Sales",
      accessToken: "tok9",
    });
    expect(mocks.encryptToken).toHaveBeenCalledWith("tok9");
    const createArg = mocks.wabaCreate.mock.calls[0][0];
    expect(createArg.data.accessToken).toBe("enc(tok9)");
    expect(createArg.data.isPrimary).toBe(false);
    // View never leaks the encrypted token.
    expect(view).not.toHaveProperty("accessToken");
    expect(view.hasOwnToken).toBe(true);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("does not claim an extra phone without verified Meta access", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaPhoneNumber: "PN-PRIMARY", wabaAccessToken: "enc(primary)" });
    mocks.verifyPhone.mockRejectedValue(new Error("Meta could not verify access"));

    await expect(addNumber("t1", { phoneNumberId: "PN-OTHER" })).rejects.toThrow(/verify access/);
    expect(mocks.verifyPhone).toHaveBeenCalledWith({ phoneNumberId: "PN-OTHER", wabaId: null, accessToken: "primary" });
    expect(mocks.wabaCreate).not.toHaveBeenCalled();
  });

  it("counts an unmirrored primary before allowing another active number", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaPhoneNumber: "PN-PRIMARY", wabaAccessToken: "enc(primary)" });
    mocks.subscriptionFindFirst.mockResolvedValue({ plan: { connectedNumberLimit: 1 } });
    mocks.verifyPhone.mockResolvedValue({ id: "PN-NEW" });
    await expect(addNumber("t1", { phoneNumberId: "PN-NEW" })).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.wabaCreate).not.toHaveBeenCalled();
  });
});

describe("reactivating WhatsApp numbers", () => {
  it("rejects reactivation at capacity, while allowing existing edits", async () => {
    const row = { id: "wn", phoneNumberId: "PN-OLD", status: "DISABLED", isPrimary: false };
    mocks.wabaFindFirst.mockResolvedValue(row);
    mocks.tenantFindUnique.mockResolvedValue({ wabaPhoneNumber: "PN-PRIMARY" });
    mocks.subscriptionFindFirst.mockResolvedValue({ plan: { connectedNumberLimit: 1 } });
    await expect(updateNumber("t1", row.id, { status: "ACTIVE" })).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.wabaUpdate).not.toHaveBeenCalled();
    mocks.wabaUpdate.mockResolvedValue({ ...row, label: "Retired" });
    await expect(updateNumber("t1", row.id, { label: "Retired" })).resolves.toMatchObject({ label: "Retired" });
  });
});
