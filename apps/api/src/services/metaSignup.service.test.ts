import { beforeAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stampVerifiedMetaBusinessId } from "../lib/metaDirectBilling";

// T-004 — exercise the Embedded Signup orchestrator with fetch mocked.
// The encryption + persist path uses the real tokenCrypto + a mocked
// prisma so we can assert the data we'd write without touching the DB.

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  tenantFindFirst: vi.fn(),
  tenantUpdate: vi.fn(),
  tenantUpdateMany: vi.fn(),
  tenantCompareAndUpdate: vi.fn(),
  numberFindUnique: vi.fn(),
  numberFindFirst: vi.fn(),
  numberFindMany: vi.fn(),
  numberUpdateMany: vi.fn(),
  numberCreate: vi.fn(),
  numberUpdate: vi.fn(),
  subscriptionFindFirst: vi.fn(),
  platformFindUnique: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
    platformSetting: { findUnique: mocks.platformFindUnique },
    wabaNumber: { findFirst: mocks.numberFindFirst, findUnique: mocks.numberFindUnique, updateMany: mocks.numberUpdateMany },
    tenant: {
      findUnique: mocks.tenantFindUnique,
      findFirst: mocks.tenantFindFirst,
      update: mocks.tenantUpdate,
      updateMany: mocks.tenantUpdateMany,
    },
  },
}));

const startBusinessApp = vi.hoisted(() => vi.fn());
vi.mock("./businessAppNumber.service", async importOriginal => ({ ...await importOriginal<typeof import("./businessAppNumber.service")>(), startBusinessApp }));

describe("metaSignup.service", () => {
  // The first load of this service is slow on a busy computer; keep it out of the first test's time limit.
  beforeAll(async () => { await import("./metaSignup.service"); }, 60_000);

  const originalFetch = global.fetch;
  const env = process.env;
  const fetchMock = vi.fn();
  const businessId = "100000000001";

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env = {
      ...env,
      META_APP_ID: "100000000010",
      META_APP_SECRET: "test_app_secret",
      META_CONFIG_ID: "100000000020",
      TENANT_TOKEN_ENCRYPTION_KEY:
        "test-kek-with-enough-entropy-for-hkdf-12345",
    };
    fetchMock.mockReset();
    vi.resetAllMocks();
    mocks.platformFindUnique.mockResolvedValue(null);
    mocks.subscriptionFindFirst.mockResolvedValue(null);
    mocks.numberFindMany.mockResolvedValue([]);
    mocks.transaction.mockImplementation((callback) => callback({
      subscription: { findFirst: mocks.subscriptionFindFirst },
      tenant: { findFirst: mocks.tenantFindFirst, findUnique: mocks.tenantFindUnique, update: mocks.tenantUpdate, updateMany: mocks.tenantCompareAndUpdate },
      wabaNumber: { findUnique: mocks.numberFindUnique, findMany: mocks.numberFindMany, updateMany: mocks.numberUpdateMany, create: mocks.numberCreate, update: mocks.numberUpdate },
    }));
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = env;
  });

  function jsonResponse(status: number, body: Record<string, unknown>): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }

  function queueVerifiedAssets(phoneNumberId = "phone_3") {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { id: "waba_2", owner_business_info: { id: businessId } }))
      .mockResolvedValueOnce(jsonResponse(200, { data: [{ id: phoneNumberId, display_phone_number: "+919000000000" }] }));
  }

  const signupInput = { code: "code_xyz", wabaId: "waba_2", phoneNumberId: "phone_3" };

  it("connects an extra number without updating primary credentials and retains it if subscription needs retry", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ wabaId: "primary_waba", wabaPhoneNumber: "primary_phone", wabaAccessToken: "primary-token" });
    mocks.numberCreate.mockImplementation(async ({ data }) => ({ id: "extra", createdAt: new Date(), ...data }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "extra-token" }));
    queueVerifiedAssets();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: [{ id: "phone_3", display_phone_number: "+919000000000" }] }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { success: false }));
    const { completeSecondaryEmbeddedSignup } = await import("./metaSignup.service");
    await expect(completeSecondaryEmbeddedSignup({ tenantId: "t_1", input: signupInput })).resolves.toEqual({
      id: "extra", wabaId: "waba_2", phoneNumberId: "phone_3", webhookSubscribed: false, onBusinessApp: false,
      registration: "retry", registrationMessage: expect.any(String),
    });
    expect(startBusinessApp).not.toHaveBeenCalled();
    expect(mocks.numberCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "t_1", isPrimary: false, accessToken: expect.stringMatching(/^v1:/) }) });
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  describe("registration right after signup", () => {
    async function connect(phone: Record<string, unknown> | null, register?: Response) {
      mocks.tenantFindUnique.mockResolvedValue({ wabaId: "primary_waba", wabaPhoneNumber: "primary_phone", wabaAccessToken: "primary-token" });
      mocks.numberCreate.mockImplementation(async ({ data }) => ({ id: "extra", createdAt: new Date(), ...data }));
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.includes("access_token")) return jsonResponse(200, { access_token: "extra-token" });
        if (url.endsWith("/register")) return register ?? jsonResponse(200, { success: true });
        if (url.endsWith("/subscribed_apps")) return jsonResponse(200, { success: true });
        if (url.includes("/phone_numbers")) return jsonResponse(200, { data: [{ id: "phone_3" }] });
        if (url.includes("is_on_biz_app")) return phone ? jsonResponse(200, { id: "phone_3", ...phone }) : jsonResponse(500, {});
        if (url.includes("owner_business_info")) return jsonResponse(200, { id: "waba_2", owner_business_info: { id: businessId } });
        throw new Error(`unexpected ${init?.method} ${url}`);
      });
      const { completeSecondaryEmbeddedSignup } = await import("./metaSignup.service");
      const result = await completeSecondaryEmbeddedSignup({ tenantId: "t_1", input: signupInput });
      const sent = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/register")).map(([, init]) => JSON.parse(String(init.body)));
      return { result, sent };
    }

    it("registers a pending number once with a new PIN and never returns the PIN", async () => {
      const { result, sent } = await connect({ status: "PENDING" });
      expect(result.registration).toBe("registered");
      expect(sent).toEqual([{ messaging_product: "whatsapp", pin: expect.stringMatching(/^\d{6}$/) }]);
      expect(JSON.stringify(result)).not.toContain(sent[0].pin);
    });

    it("asks for the owner's PIN when Meta already has one, keeping the connection", async () => {
      const { result, sent } = await connect({ status: "PENDING" }, jsonResponse(400, { error: { code: 133005 } }));
      expect(result).toMatchObject({ id: "extra", registration: "needs_pin", registrationMessage: expect.stringContaining("already has a two-step PIN") });
      expect(sent).toHaveLength(1);
    });

    it.each([
      ["already connected", { status: "CONNECTED" }, "registered"],
      ["still used in the Business app", { status: "PENDING", is_on_biz_app: true }, "retry"],
      ["unreadable", null, "retry"],
    ])("sends no registration for a number that is %s", async (_name, phone, registration) => {
      const { result, sent } = await connect(phone);
      expect(result.registration).toBe(registration);
      expect(sent).toEqual([]);
    });
  });

  it("only refreshes a secondary number within its workspace, with the saved Meta IDs", async () => {
    const { completeSecondaryEmbeddedSignup } = await import("./metaSignup.service");
    const run = () => completeSecondaryEmbeddedSignup({ tenantId: "t_1", input: signupInput, numberId: "extra" });
    await expect(run()).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.numberFindFirst).toHaveBeenCalledWith({ where: { id: "extra", tenantId: "t_1", isPrimary: false } });
    mocks.numberFindFirst.mockResolvedValue({ id: "extra", phoneNumberId: "another-phone", wabaId: "waba_2" });
    await expect(run()).rejects.toMatchObject({ statusCode: 409 });
    expect(fetchMock).not.toHaveBeenCalled();

    mocks.numberFindFirst.mockResolvedValue({ id: "extra", phoneNumberId: "phone_3", wabaId: "waba_2", accessToken: "old-token", status: "DISABLED" });
    mocks.numberUpdateMany.mockResolvedValue({ count: 1 });
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "extra-token" }));
    queueVerifiedAssets();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { success: true }));
    await expect(run()).resolves.toMatchObject({ id: "extra", webhookSubscribed: true });
    expect(mocks.numberUpdateMany).toHaveBeenCalledWith({
      where: { id: "extra", tenantId: "t_1", isPrimary: false, phoneNumberId: "phone_3", wabaId: "waba_2", accessToken: "old-token" },
      data: { accessToken: expect.stringMatching(/^v1:/), wabaId: "waba_2" },
    });
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  it("registers only the active extra number verified in its saved WhatsApp account", async () => {
    const { registerSecondaryWhatsAppPhone } = await import("./metaSignup.service");
    await expect(registerSecondaryWhatsAppPhone("t_1", "foreign", "012345")).rejects.toMatchObject({ statusCode: 404 });
    expect(fetchMock).not.toHaveBeenCalled();
    const number = { phoneNumberId: "phone_3", wabaId: "waba_2", accessToken: "secondary-token", status: "ACTIVE", isPrimary: false };
    mocks.numberFindFirst.mockResolvedValue(number);
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: [{ id: "phone_3" }] }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { success: true }));
    await expect(registerSecondaryWhatsAppPhone("t_1", "extra", "012345")).resolves.toEqual({ registered: true });
    expect(fetchMock).toHaveBeenNthCalledWith(2, expect.stringContaining("/phone_3/register"), expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer secondary-token" }),
      body: JSON.stringify({ messaging_product: "whatsapp", pin: "012345" }), redirect: "error",
    }));
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  it.each([[true, 1], [false, 0]])("finds the Business app number itself and believes Meta, not the browser (on app: %s)", async (onApp, starts) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "fixture-token" }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: [{ id: "phone_3", is_on_biz_app: onApp }] }));
    queueVerifiedAssets();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { success: true }));
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1" });
    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    const input = { code: "code_xyz", wabaId: "waba_2", businessApp: true, ...(onApp ? {} : { phoneNumberId: "phone_3" }) };
    await expect(completeEmbeddedSignup({ tenantId: "t_1", input })).resolves.toMatchObject({ phoneNumberId: "phone_3", onBusinessApp: onApp });
    expect(startBusinessApp).toHaveBeenCalledTimes(starts);
    if (onApp) expect(startBusinessApp).toHaveBeenCalledWith("t_1", "phone_3");
  });

  it("saves nothing when Meta lists no number on the Business app", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "fixture-token" }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: [{ id: "phone_3", is_on_biz_app: false }] }));
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1" });
    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    await expect(completeEmbeddedSignup({ tenantId: "t_1", input: { code: "c", wabaId: "waba_2", businessApp: true } })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  it("blocks a first primary at capacity before changing the connection or subscribing", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "fixture-token" }));
    queueVerifiedAssets();
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1", wabaPhoneNumber: null });
    mocks.subscriptionFindFirst.mockResolvedValue({ plan: { connectedNumberLimit: 1 } });
    mocks.numberFindMany.mockResolvedValue([{ phoneNumberId: "existing-secondary" }]);
    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    await expect(completeEmbeddedSignup({ tenantId: "t_1", input: signupInput })).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.numberCreate).not.toHaveBeenCalled();
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("allows a primary replacement even when the current workspace is over its new limit", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "fixture-token" }));
    queueVerifiedAssets();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { success: true }));
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1", wabaPhoneNumber: "old-primary" });
    mocks.subscriptionFindFirst.mockResolvedValue({ plan: { connectedNumberLimit: 1 } });
    mocks.numberFindMany.mockResolvedValue([{ phoneNumberId: "existing-secondary" }]);
    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    await expect(completeEmbeddedSignup({ tenantId: "t_1", input: signupInput })).resolves.toMatchObject({ phoneNumberId: "phone_3" });
    expect(mocks.numberCreate).toHaveBeenCalledTimes(1);
  });

  it("verifies the owner and number, claims the phone, and persists the encrypted token before subscribing", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(200, {
          access_token: "EAAlonglivedtoken_X1Y2Z3",
          token_type: "bearer",
          expires_in: 60 * 60 * 24 * 60,
        }),
      );
    queueVerifiedAssets();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { success: true }));
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1" });
    mocks.tenantUpdate.mockImplementation(async ({ data }) => data);

    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    const result = await completeEmbeddedSignup({
      tenantId: "t_1",
      input: signupInput,
    });

    expect(result).toMatchObject({
      tenantId: "t_1",
      metaBusinessId: businessId,
      wabaId: "waba_2",
      phoneNumberId: "phone_3",
      webhookSubscribed: true,
    });
    // Token preview never reveals more than first 6 + last 4 chars.
    expect(result.accessTokenPreview).toBe("EAAlon…Y2Z3");

    // The persisted access token is encrypted, never plain.
    const updateCall = mocks.tenantUpdate.mock.calls[0][0];
    expect(updateCall.data.wabaAccessToken).not.toContain("EAAlonglivedtoken");
    expect(updateCall.data.wabaAccessToken.startsWith("v1:")).toBe(true);
    expect(updateCall.data.metaBusinessId).toBe(stampVerifiedMetaBusinessId(businessId));
    expect(updateCall.data.wabaId).toBe("waba_2");
    expect(updateCall.data.wabaPhoneNumber).toBe("phone_3");
    expect(mocks.numberCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "t_1", phoneNumberId: "phone_3", isPrimary: true, accessToken: null }) });
    expect(mocks.numberUpdateMany).toHaveBeenCalledWith({
      where: { tenantId: "t_1", isPrimary: true, phoneNumberId: { not: "phone_3" } },
      data: { isPrimary: false, status: "DISABLED" },
    });
    expect(mocks.tenantUpdate.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[3]);
    expect(mocks.tenantUpdateMany).toHaveBeenCalledWith({ where: expect.objectContaining({ id: "t_1", wabaAccessToken: updateCall.data.wabaAccessToken }), data: { wabaLastSyncError: null } });
  });

  it("exposes the app and login configuration IDs only", async () => {
    const { getEmbeddedSignupConfig } = await import("./metaSignup.service");
    await expect(getEmbeddedSignupConfig()).resolves.toEqual({ appId: "100000000010", configId: "100000000020" });
    process.env.META_CONFIG_ID = "invalid-config";
    await expect(getEmbeddedSignupConfig()).resolves.toBeNull();
    delete process.env.META_CONFIG_ID;
    await expect(getEmbeddedSignupConfig()).resolves.toBeNull();
  });

  it("rejects an owner mismatch or phone outside the selected account before writing or subscribing", async () => {
    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1" });
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "token" }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { id: "waba_2", owner_business_info: { id: "100000000002" } }));
    await expect(completeEmbeddedSignup({ tenantId: "t_1", input: { ...signupInput, businessId } })).rejects.toMatchObject({ statusCode: 400 });
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "token" }));
    queueVerifiedAssets("different_phone");
    await expect(completeEmbeddedSignup({ tenantId: "t_1", input: signupInput })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes("subscribed_apps"))).toBe(true);
  });

  it("refuses an existing cross-tenant phone claim before subscribing to Meta", async () => {
    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1" });
    mocks.numberFindUnique.mockResolvedValue({ id: "n_1", tenantId: "t_2" });
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "token" }));
    queueVerifiedAssets();
    await expect(completeEmbeddedSignup({ tenantId: "t_1", input: signupInput })).rejects.toMatchObject({ statusCode: 409 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  it("refuses to start when META_APP_ID / META_APP_SECRET are placeholder values", async () => {
    process.env.META_APP_ID = "your_meta_app_id"; // .env.example placeholder
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1" });

    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    await expect(
      completeEmbeddedSignup({
        tenantId: "t_1",
        input: {
          code: "code_xyz",
          businessId: "biz_1",
          wabaId: "waba_2",
          phoneNumberId: "phone_3",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: /Meta Embedded Signup is not configured/,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  it("bubbles Meta OAuth errors with the Meta-provided message", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(400, {
        error: {
          message: "Invalid verification code format.",
          type: "OAuthException",
        },
      }),
    );
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1" });

    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    await expect(
      completeEmbeddedSignup({
        tenantId: "t_1",
        input: {
          code: "bad_code",
          businessId: "biz_1",
          wabaId: "waba_2",
          phoneNumberId: "phone_3",
        },
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: /Invalid verification code format/,
    });
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  it("persists the token even when the subscribe step fails (operator can retry)", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "EAA_okay_token_a1b2" }));
    queueVerifiedAssets();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { success: false }));
    mocks.tenantFindUnique.mockResolvedValue({ id: "t_1" });
    mocks.tenantUpdate.mockImplementation(async ({ data }) => data);

    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    const result = await completeEmbeddedSignup({
      tenantId: "t_1",
      input: { ...signupInput, businessId },
    });

    expect(result.webhookSubscribed).toBe(false);
    // Token still persisted (encrypted) so the operator only retries the
    // subscribe step, not the whole onboarding.
    const updateCall = mocks.tenantUpdate.mock.calls[0][0];
    expect(updateCall.data.wabaAccessToken.startsWith("v1:")).toBe(true);
    expect(updateCall.data.wabaLastSyncError).toMatch(/Webhook subscription needs attention/);
    expect(mocks.tenantUpdateMany).not.toHaveBeenCalled();
  });

  it("rejects 404 when the tenant doesn't exist", async () => {
    mocks.tenantFindUnique.mockResolvedValue(null);

    const { completeEmbeddedSignup } = await import("./metaSignup.service");
    await expect(
      completeEmbeddedSignup({
        tenantId: "t_missing",
        input: {
          code: "code",
          businessId: "b",
          wabaId: "w",
          phoneNumberId: "p",
        },
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  const connectedTenant = { metaBusinessId: stampVerifiedMetaBusinessId(businessId), wabaId: "waba_2", wabaPhoneNumber: "phone_3", wabaAccessToken: "saved_token" };

  describe("reconnect", () => {
    const saved = { id: "t_1", ...connectedTenant, wabaDisplayPhoneNumber: "+919000000000" };
    const reconnect = async (input = signupInput) => {
      const { completeEmbeddedSignup } = await import("./metaSignup.service");
      return completeEmbeddedSignup({ tenantId: "t_1", input, mode: "reconnect" });
    };

    beforeEach(() => {
      mocks.tenantFindUnique.mockResolvedValue(saved);
      mocks.numberFindUnique.mockResolvedValue({ id: "primary-mirror", tenantId: "t_1" });
      mocks.tenantCompareAndUpdate.mockResolvedValue({ count: 1 });
    });

    it("rejects a different WABA, secondary phone or missing primary before redeeming the Meta code", async () => {
      await expect(reconnect({ ...signupInput, wabaId: "another_waba" })).rejects.toMatchObject({ statusCode: 409 });
      await expect(reconnect({ ...signupInput, phoneNumberId: "secondary_phone" })).rejects.toMatchObject({ statusCode: 409 });
      mocks.tenantFindUnique.mockResolvedValue({ ...saved, wabaPhoneNumber: null });
      await expect(reconnect()).rejects.toMatchObject({ statusCode: 409 });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it.each([
      ["direct", saved.metaBusinessId, saved.wabaAccessToken],
      ["legacy", businessId, saved.wabaAccessToken],
      ["manual without a token", null, null],
    ])("refreshes %s credentials without rewriting billing, number identity or profile", async (_label, metaBusinessId, oldToken) => {
      mocks.tenantFindUnique.mockResolvedValue({ ...saved, metaBusinessId, wabaAccessToken: oldToken });
      const freshToken = "EAAlonglivedtoken_X1Y2Z3";
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: freshToken, expires_in: 60 }));
      queueVerifiedAssets();
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { success: true }));

      await expect(reconnect()).resolves.toMatchObject({
        tenantId: "t_1", metaBusinessId: businessId, wabaId: "waba_2", phoneNumberId: "phone_3",
        accessTokenPreview: "EAAlon…Y2Z3", webhookSubscribed: true,
      });

      const [update] = mocks.tenantCompareAndUpdate.mock.calls[0];
      expect(update.where).toEqual({
        id: "t_1", metaBusinessId, wabaId: "waba_2", wabaPhoneNumber: "phone_3", wabaAccessToken: oldToken,
      });
      expect(update.data).toEqual({
        wabaAccessToken: expect.stringMatching(/^v1:/), wabaTokenExpiresAt: expect.any(Date),
        wabaTokenExpiryWarnedAt: null, wabaLastSyncError: expect.stringContaining("Webhook subscription needs attention"),
      });
      const { decryptTokenIfNeeded } = await import("../lib/tokenCrypto");
      expect(decryptTokenIfNeeded(update.data.wabaAccessToken)).toBe(freshToken);
      expect(mocks.tenantUpdate).not.toHaveBeenCalled();
      expect(mocks.numberCreate).not.toHaveBeenCalled();
      expect(mocks.numberUpdate).toHaveBeenCalledWith({
        where: { id: "primary-mirror" },
        data: { wabaId: "waba_2", displayPhoneNumber: saved.wabaDisplayPhoneNumber, accessToken: null, isPrimary: true, status: "ACTIVE" },
      });
      expect(fetchMock).toHaveBeenNthCalledWith(3, expect.stringContaining("/waba_2/phone_numbers"), expect.objectContaining({ headers: { Authorization: `Bearer ${freshToken}` } }));
      expect(fetchMock).toHaveBeenNthCalledWith(4, expect.stringMatching(/\/waba_2\/subscribed_apps$/), expect.objectContaining({ method: "POST", headers: { Authorization: `Bearer ${freshToken}` } }));
      expect(mocks.numberUpdate.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[3]);
      expect(mocks.tenantUpdateMany).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: "t_1", wabaId: "waba_2", wabaPhoneNumber: "phone_3", wabaAccessToken: update.data.wabaAccessToken }),
        data: { wabaLastSyncError: null },
      });
    });

    it("rejects a changed verified owner or unverified phone with no local write or subscription", async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "fresh_token" }))
        .mockResolvedValueOnce(jsonResponse(200, { id: "waba_2", owner_business_info: { id: "100000000099" } }))
        .mockResolvedValueOnce(jsonResponse(200, { data: [{ id: "phone_3" }] }));
      await expect(reconnect()).rejects.toMatchObject({ statusCode: 409 });

      fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "fresh_token" }));
      queueVerifiedAssets("another_phone");
      await expect(reconnect()).rejects.toMatchObject({ statusCode: 400 });
      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes("subscribed_apps"))).toBe(false);
    });

    it("rejects a concurrent change instead of overwriting the newer connection or subscribing", async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "fresh_token" }));
      queueVerifiedAssets();
      mocks.tenantCompareAndUpdate.mockResolvedValue({ count: 0 });

      await expect(reconnect()).rejects.toMatchObject({ statusCode: 409, message: /changed while reconnecting/ });
      expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
      expect(mocks.numberUpdate).not.toHaveBeenCalled();
      expect(mocks.tenantUpdateMany).not.toHaveBeenCalled();
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("keeps the newly saved token and retry state when Meta does not subscribe", async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "fresh_token" }));
      queueVerifiedAssets();
      fetchMock.mockResolvedValueOnce(jsonResponse(403, { success: false }));

      await expect(reconnect()).resolves.toMatchObject({ webhookSubscribed: false });
      expect(mocks.tenantCompareAndUpdate).toHaveBeenCalledTimes(1);
      expect(mocks.tenantUpdateMany).not.toHaveBeenCalled();
    });

    it("tries the message subscription once more after a brief Meta failure", async () => {
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { access_token: "fresh_token" }));
      queueVerifiedAssets();
      fetchMock.mockResolvedValueOnce(jsonResponse(500, {})).mockResolvedValueOnce(jsonResponse(200, { success: true }));

      await expect(reconnect()).resolves.toMatchObject({ webhookSubscribed: true });
      expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("subscribed_apps"))).toHaveLength(2);
    });
  });

  it("registers only the saved primary number with the provided PIN", async () => {
    const { registerTenantWhatsAppPhone } = await import("./metaSignup.service");
    mocks.tenantFindUnique.mockResolvedValue(connectedTenant);
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { success: true }));
    await expect(registerTenantWhatsAppPhone("t_1", "phone_3", "012345")).resolves.toEqual({ registered: true });
    expect(mocks.tenantFindUnique.mock.calls[0][0].where).toEqual({ id: "t_1" });
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/phone_3\/register$/), expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ messaging_product: "whatsapp", pin: "012345" }),
      headers: { Authorization: "Bearer saved_token", "Content-Type": "application/json" },
    }));
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });

  it.each([
    [400, 133005, 400, /PIN does not match/],
    [400, 133006, 400, /not verified this phone number/],
    [400, 133015, 400, /recently deleted/],
    [429, 133016, 400, /limited registration attempts for this number/],
    [500, 133008, 400, /Too many wrong PIN attempts/],
    [400, 999999, 400, /could not register this phone/],
    [503, undefined, 502, /registration is unavailable/],
  ])("explains a Meta %s/%s registration failure without provider text", async (status, code, statusCode, message) => {
    const { registerTenantWhatsAppPhone } = await import("./metaSignup.service");
    mocks.tenantFindUnique.mockResolvedValue(connectedTenant);
    fetchMock.mockResolvedValueOnce(jsonResponse(status, { error: { code, message: "raw provider text" } }));
    const error = await registerTenantWhatsAppPhone("t_1", "phone_3", "012345").catch((caught: Error) => caught);
    expect(error).toMatchObject({ statusCode, message: expect.stringMatching(message) });
    expect((error as Error).message).not.toContain("raw provider text");
  });

  it.each([
    ["CONNECTED", "phone_3", true],
    ["PENDING", "phone_3", false],
    ["CONNECTED", "another_phone", false],
  ])("checks the phone when Meta's registration answer is lost (%s, %s)", async (status, id, registered) => {
    const { registerTenantWhatsAppPhone } = await import("./metaSignup.service");
    mocks.tenantFindUnique.mockResolvedValue(connectedTenant);
    fetchMock.mockRejectedValueOnce(new DOMException("Timed out", "TimeoutError")).mockResolvedValueOnce(jsonResponse(200, { id, status }));
    const result = registerTenantWhatsAppPhone("t_1", "phone_3");
    if (registered) await expect(result).resolves.toEqual({ registered: true });
    else await expect(result).rejects.toMatchObject({ statusCode: 502 });
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/register"))).toHaveLength(1);
  });

  it("rejects a stale registration form without sending the PIN to Meta", async () => {
    const { registerTenantWhatsAppPhone } = await import("./metaSignup.service");
    mocks.tenantFindUnique.mockResolvedValue(connectedTenant);

    await expect(registerTenantWhatsAppPhone("t_1", "previous_phone", "012345"))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires old browser-stamped connections to reconnect before using direct setup", async () => {
    const { registerTenantWhatsAppPhone, recheckTenantMetaBilling } = await import("./metaSignup.service");
    mocks.tenantFindUnique.mockResolvedValue({ ...connectedTenant, metaBusinessId: businessId });
    await expect(registerTenantWhatsAppPhone("t_1", "phone_3", "012345")).rejects.toMatchObject({ statusCode: 400 });
    await expect(recheckTenantMetaBilling("t_1")).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports payment errors only from the connected WABA and stays unknown without a conclusive signal", async () => {
    const { recheckTenantMetaBilling } = await import("./metaSignup.service");
    mocks.tenantFindUnique.mockResolvedValue(connectedTenant);
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { id: "waba_2", health_status: { can_send_message: "BLOCKED", entities: [{ id: "waba_2", entity_type: "WABA", errors: [{ error_code: 141006, error_description: "raw provider text" }] }] } }))
      .mockResolvedValueOnce(jsonResponse(200, { id: "waba_2", health_status: { can_send_message: "BLOCKED", entities: [{ id: businessId, entity_type: "BUSINESS", errors: [{ error_code: 141006 }] }] } }))
      .mockResolvedValueOnce(jsonResponse(200, { id: "waba_2", health_status: { can_send_message: "BLOCKED", entities: [{ id: "phone_3", entity_type: "PHONE_NUMBER", errors: [{ error_code: "131042" }] }] } }))
      .mockResolvedValueOnce(jsonResponse(200, { id: "waba_2", health_status: { can_send_message: "BLOCKED", entities: [{ id: "other_waba", entity_type: "WABA", errors: [{ error_code: 141006 }] }] } }))
      .mockResolvedValueOnce(jsonResponse(200, { id: "waba_2", health_status: { can_send_message: "AVAILABLE" } }))
      .mockResolvedValueOnce(jsonResponse(403, { error: { code: 200 } }));
    await expect(recheckTenantMetaBilling("t_1")).resolves.toEqual({ status: "action_required", errorCode: "141006" });
    await expect(recheckTenantMetaBilling("t_1")).resolves.toEqual({ status: "action_required", errorCode: "141006" });
    await expect(recheckTenantMetaBilling("t_1")).resolves.toEqual({ status: "action_required", errorCode: "131042" });
    await expect(recheckTenantMetaBilling("t_1")).resolves.toEqual({ status: "unknown" });
    await expect(recheckTenantMetaBilling("t_1")).resolves.toEqual({ status: "available" });
    await expect(recheckTenantMetaBilling("t_1")).resolves.toEqual({ status: "unknown" });
  });

  // ---- syncWhatsAppBusinessProfile (T-004 follow-up) -------------------

  it("syncs business profile: phone-number verified_name wins over WABA name", async () => {
    fetchMock
      // first call: phone-number profile
      .mockResolvedValueOnce(
        jsonResponse(200, {
          data: [
            {
              about: "We sell artisanal coffee.",
              verified_name: "Cutz & Bangs Coffee",
              vertical: "Restaurant",
            },
          ],
        }),
      )
      // second call: WABA profile
      .mockResolvedValueOnce(
        jsonResponse(200, {
          name: "Cutz & Bangs LLC",
          vertical: "Other",
        }),
      );
    mocks.tenantFindUnique.mockResolvedValue({
      wabaId: "waba_2",
      wabaPhoneNumber: "phone_3",
      // valid envelope-encrypted token so decryptTokenIfNeeded round-trips.
      // simpler: store plaintext; decryptTokenIfNeeded passes it through.
      wabaAccessToken: "plain_token",
    });
    mocks.tenantUpdate.mockImplementation(async ({ data }) => data);

    const { syncWhatsAppBusinessProfile } = await import(
      "./metaSignup.service"
    );
    const result = await syncWhatsAppBusinessProfile({ tenantId: "t_1" });
    expect(result.name).toBe("Cutz & Bangs Coffee");
    expect(result.vertical).toBe("Restaurant");
    expect(result.about).toBe("We sell artisanal coffee.");

    const updateCall = mocks.tenantUpdate.mock.calls[0][0];
    expect(updateCall.data.wabaBusinessName).toBe("Cutz & Bangs Coffee");
    expect(updateCall.data.wabaBusinessVertical).toBe("Restaurant");
    expect(updateCall.data.wabaBusinessProfileSyncedAt).toBeInstanceOf(Date);
  });

  it("falls back to WABA name when phone-number verified_name is empty", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(200, { data: [{ about: "" }] }))
      .mockResolvedValueOnce(
        jsonResponse(200, { name: "Acme Corp", vertical: "Retail" }),
      );
    mocks.tenantFindUnique.mockResolvedValue({
      wabaId: "waba_2",
      wabaPhoneNumber: "phone_3",
      wabaAccessToken: "plain_token",
    });
    mocks.tenantUpdate.mockImplementation(async ({ data }) => data);

    const { syncWhatsAppBusinessProfile } = await import(
      "./metaSignup.service"
    );
    const result = await syncWhatsAppBusinessProfile({ tenantId: "t_1" });
    expect(result.name).toBe("Acme Corp");
    expect(result.vertical).toBe("Retail");
    expect(result.about).toBeNull();
  });

  it("rejects when WhatsApp isn't connected yet", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      wabaId: null,
      wabaPhoneNumber: null,
      wabaAccessToken: null,
    });

    const { syncWhatsAppBusinessProfile } = await import(
      "./metaSignup.service"
    );
    await expect(
      syncWhatsAppBusinessProfile({ tenantId: "t_1" }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: /WhatsApp must be connected/,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces Meta error messages from the phone-profile endpoint", async () => {
    // Both fetches run via Promise.all — mock both so only the first
    // rejects with the message we're asserting on.
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(403, {
          error: { message: "Insufficient permissions on this WABA." },
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { name: "ignored" }));
    mocks.tenantFindUnique.mockResolvedValue({
      wabaId: "waba_2",
      wabaPhoneNumber: "phone_3",
      wabaAccessToken: "plain_token",
    });

    const { syncWhatsAppBusinessProfile } = await import(
      "./metaSignup.service"
    );
    await expect(
      syncWhatsAppBusinessProfile({ tenantId: "t_1" }),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: /Insufficient permissions/,
    });
    expect(mocks.tenantUpdate).not.toHaveBeenCalled();
  });
});
