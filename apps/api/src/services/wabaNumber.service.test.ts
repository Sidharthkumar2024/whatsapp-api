import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  wabaFindUnique: vi.fn(),
  wabaFindFirst: vi.fn(),
  wabaFindMany: vi.fn(),
  wabaCreate: vi.fn(),
  wabaUpdate: vi.fn(),
  wabaDeleteMany: vi.fn(),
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
      deleteMany: mocks.wabaDeleteMany,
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
  checkNumberHealth,
  removeNumber,
  resolveSendIdentity,
  resolveSendIdentities,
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

describe("resolveSendIdentities", () => {
  it("uses two owned queries and the same direct-primary, own-token and fallback rules", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ metaBusinessId: stampVerifiedMetaBusinessId("1234"), wabaPhoneNumber: "PN-1", wabaAccessToken: "enc(primaryToken)" });
    mocks.wabaFindMany.mockResolvedValue([
      { id: "primary", tenantId: "t1", phoneNumberId: "PN-1", accessToken: "enc(staleMirror)", isPrimary: true, status: "ACTIVE" },
      { id: "own", tenantId: "t1", phoneNumberId: "PN-2", accessToken: "enc(ownToken)", isPrimary: false, status: "ACTIVE" },
      { id: "fallback", tenantId: "t1", phoneNumberId: "PN-3", accessToken: null, isPrimary: false, status: "ACTIVE" },
      { id: "disabled", tenantId: "t1", phoneNumberId: "PN-4", accessToken: "enc(disabledToken)", isPrimary: false, status: "DISABLED" },
      { id: "foreign", tenantId: "other", phoneNumberId: "PN-5", accessToken: "enc(foreignToken)", isPrimary: false, status: "ACTIVE" },
    ]);
    const result = await resolveSendIdentities("t1", ["primary", "own", "fallback", "disabled", "foreign", "own"]);
    expect(result.get("primary")).toEqual({ phoneNumberId: "PN-1", accessToken: "primaryToken" });
    expect(result.get("own")).toEqual({ phoneNumberId: "PN-2", accessToken: "ownToken" });
    expect(result.get("fallback")).toEqual({ phoneNumberId: "PN-3", accessToken: "primaryToken" });
    expect(result.get("disabled")).toBeNull(); expect(result.has("foreign")).toBe(false);
    expect(mocks.wabaFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "t1", id: { in: ["primary", "own", "fallback", "disabled", "foreign"] } } }));
    expect(mocks.tenantFindUnique).toHaveBeenCalledTimes(1); expect(mocks.wabaFindFirst).not.toHaveBeenCalled();
  });
  it("performs no credential query for an empty selection", async () => {
    expect(await resolveSendIdentities("t1", [])).toEqual(new Map()); expect(mocks.wabaFindMany).not.toHaveBeenCalled(); expect(mocks.tenantFindUnique).not.toHaveBeenCalled();
  });
});

describe("checkNumberHealth", () => {
  const phoneNumberId = "1234567890";
  const graphFetch = vi.fn();
  const number = { phoneNumberId, accessToken: "enc(extraToken)", isPrimary: false, status: "ACTIVE" };

  beforeEach(() => {
    graphFetch.mockReset();
    vi.stubGlobal("fetch", graphFetch);
    mocks.wabaFindFirst.mockResolvedValue(number);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("reads the exact extra number with its own credential and returns only public health fields", async () => {
    graphFetch.mockResolvedValue(Response.json({
      id: phoneNumberId,
      quality_rating: "GREEN",
      whatsapp_business_manager_messaging_limit: 2000,
      status: "CONNECTED",
      name_status: "APPROVED",
      verified_name: "Sample Business",
      code_verification_status: "VERIFIED",
      throughput: { level: "STANDARD" },
      health_status: { can_send_message: "BLOCKED", entities: [
        { entity_type: "WABA", can_send_message: "BLOCKED", id: "private-id", errors: [{ error_description: "Private details" }] },
        { entity_type: "PHONE_NUMBER", can_send_message: "AVAILABLE" },
        { entity_type: "BUSINESS", id: "10000000002" },
        { entity_type: "UNKNOWN", can_send_message: "LIMITED" },
      ] },
      access_token: "private-token",
    }));

    expect(await checkNumberHealth("t1", "wn2")).toEqual({
      status: "available",
      checkedAt: expect.any(String),
      qualityRating: "GREEN",
      messagingLimit: "2000",
      phoneStatus: "CONNECTED",
      nameStatus: "APPROVED",
      verifiedName: "Sample Business",
      throughput: "STANDARD",
      businessPortfolioId: "10000000002",
      verificationStatus: "VERIFIED",
      messagingStatus: "BLOCKED",
      entities: [{ type: "WABA", messagingStatus: "BLOCKED" }, { type: "PHONE_NUMBER", messagingStatus: "AVAILABLE" }],
      reason: null,
    });
    expect(mocks.wabaFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "wn2", tenantId: "t1" } }));
    const [url, options] = graphFetch.mock.calls[0];
    expect(new URL(url).pathname.endsWith(`/${phoneNumberId}`)).toBe(true);
    expect(new URL(url).searchParams.get("fields")?.split(",")).toContain("health_status");
    expect(new URL(url).searchParams.has("access_token")).toBe(false);
    expect(options).toMatchObject({ headers: { Authorization: "Bearer extraToken" }, redirect: "error" });
    expect(mocks.tenantFindUnique).not.toHaveBeenCalled();
    expect(mocks.wabaUpdate).not.toHaveBeenCalled();
  });

  it.each([true, false])("uses the tenant token for a verified primary or an extra without an own token (%s)", async (isPrimary) => {
    mocks.wabaFindFirst.mockResolvedValue({ ...number, isPrimary, accessToken: isPrimary ? "enc(staleMirror)" : null });
    mocks.tenantFindUnique.mockResolvedValue({
      wabaAccessToken: "enc(primaryToken)",
      wabaPhoneNumber: isPrimary ? phoneNumberId : "other-primary",
      metaBusinessId: stampVerifiedMetaBusinessId("1234"),
    });
    graphFetch.mockResolvedValue(Response.json({ id: phoneNumberId, quality_rating: "UNKNOWN" }));

    expect(await checkNumberHealth("t1", "wn2")).toMatchObject({
      status: "available", qualityRating: "UNKNOWN", messagingLimit: null, messagingStatus: null,
    });
    expect(graphFetch).toHaveBeenCalledWith(expect.stringContaining(`/${phoneNumberId}?`), expect.objectContaining({
      headers: { Authorization: "Bearer primaryToken" },
    }));
  });

  it("does not query Meta for another tenant’s number, a disabled number or a number without credentials", async () => {
    mocks.wabaFindFirst.mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...number, status: "DISABLED" })
      .mockResolvedValueOnce({ ...number, accessToken: null });
    mocks.tenantFindUnique.mockResolvedValue(null);
    await expect(checkNumberHealth("t1", "foreign-number")).rejects.toMatchObject({ statusCode: 404 });
    await expect(checkNumberHealth("t1", "wn2")).resolves.toMatchObject({ status: "unavailable", reason: "disabled" });
    await expect(checkNumberHealth("t1", "wn2")).resolves.toMatchObject({ status: "unavailable", reason: "missing_credentials" });
    expect(graphFetch).not.toHaveBeenCalled();
  });

  it("reports unavailable for Meta errors, a wrong phone, absent metrics and failed fetches", async () => {
    graphFetch.mockResolvedValueOnce(Response.json({ error: { message: "raw provider secret" } }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ id: "another-phone", quality_rating: "GREEN" }))
      .mockResolvedValueOnce(Response.json({ id: phoneNumberId, throughput: { level: "STANDARD" } }))
      .mockRejectedValueOnce(new Error("private timeout detail"));

    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(await checkNumberHealth("t1", "wn2")).toEqual({
        status: "unavailable", checkedAt: expect.any(String), qualityRating: null, messagingLimit: null,
        phoneStatus: null, nameStatus: null, verificationStatus: null, messagingStatus: null, reason: "meta_unavailable",
      });
    }
  });

  it("identifies rejected Meta credentials without exposing provider details", async () => {
    graphFetch.mockResolvedValueOnce(Response.json({ error: { code: 190, message: "private expired token detail" } }, { status: 401 }));
    const result = await checkNumberHealth("t1", "wn2");
    expect(result).toMatchObject({ status: "unavailable", reason: "invalid_credentials", messagingStatus: null });
    expect(JSON.stringify(result)).not.toContain("private expired token detail");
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

describe("removing WhatsApp numbers", () => {
  const row = { phoneNumberId: "PN-EXTRA", isPrimary: false, tenant: { wabaPhoneNumber: "PN-PRIMARY" } };

  beforeEach(() => {
    mocks.wabaFindFirst.mockResolvedValue(row);
  });

  it("deletes only an unused secondary in the current workspace", async () => {
    mocks.wabaDeleteMany.mockResolvedValue({ count: 1 });

    await expect(removeNumber("t1", "extra")).resolves.toBeUndefined();
    expect(mocks.wabaFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "extra", tenantId: "t1" } }));
    expect(mocks.wabaDeleteMany).toHaveBeenCalledWith({
      where: { id: "extra", tenantId: "t1", isPrimary: false, conversations: { none: {} } },
    });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });

  it("rejects deletion when history still references the sender", async () => {
    mocks.wabaDeleteMany.mockResolvedValue({ count: 0 });

    await expect(removeNumber("t1", "used-extra")).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("Disable it to keep its conversations"),
    });
  });

  it("does not delete a foreign, primary, or stale primary mirror", async () => {
    mocks.wabaFindFirst.mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...row, isPrimary: true })
      .mockResolvedValueOnce({ ...row, phoneNumberId: "PN-PRIMARY" });

    await expect(removeNumber("t1", "foreign")).rejects.toMatchObject({ statusCode: 404 });
    await expect(removeNumber("t1", "primary")).rejects.toMatchObject({ statusCode: 400 });
    await expect(removeNumber("t1", "stale-primary")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.wabaDeleteMany).not.toHaveBeenCalled();
  });

  it("reports concurrent writes as a conflict", async () => {
    mocks.wabaDeleteMany.mockRejectedValue({ code: "P2034" });

    await expect(removeNumber("t1", "extra")).rejects.toMatchObject({ statusCode: 409 });
  });
});
