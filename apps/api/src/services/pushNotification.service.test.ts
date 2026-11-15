import { createECDH, generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  conversationViewers: vi.fn(),
  findDevices: vi.fn(),
  findDevice: vi.fn(),
  deleteDevices: vi.fn(),
  upsertDevice: vi.fn(),
  transaction: vi.fn(),
  sessionActive: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  DevicePlatform: { ANDROID: "ANDROID", IOS: "IOS", WEB: "WEB" },
  prisma: {
    $transaction: mocks.transaction,
    userDevice: {
      findMany: mocks.findDevices, findFirst: mocks.findDevice, deleteMany: mocks.deleteDevices, upsert: mocks.upsertDevice,
    },
  },
}));
vi.mock("./conversationAccess", () => ({ conversationViewers: mocks.conversationViewers }));
vi.mock("./platformSession.service", () => ({ isPlatformSessionActive: mocks.sessionActive }));

const projectId = "nexa-flow-test";
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const vapidKey = createECDH("prime256v1").generateKeys().toString("base64url");
const firebaseConfig = { apiKey: "public-test-key", projectId, messagingSenderId: "123", appId: "1:123:web:test" };
const senderConfig = {
  project_id: projectId,
  client_email: "fcm@example.test",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
};

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv("FIREBASE_SERVICE_ACCOUNT_JSON", JSON.stringify(senderConfig));
  vi.stubEnv("FIREBASE_WEB_CONFIG_JSON", JSON.stringify({ ...firebaseConfig, private_key: "never return this field" }));
  vi.stubEnv("FIREBASE_WEB_VAPID_KEY", vapidKey);
  vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "false");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("browser push", () => {
  it("publishes only the public Firebase config when the sender uses the same project", async () => {
    const { getWebPushConfig } = await import("./pushNotification.service");
    expect(getWebPushConfig()).toEqual({ enabled: true, firebaseConfig, vapidKey });
  });

  it("masks the native preview's fallback phone title for a restricted viewer", async () => {
    const { sendToConversationViewers } = await import("./pushNotification.service");
    mocks.conversationViewers.mockResolvedValue([{ id: "viewer", maskPhone: true }]);
    mocks.findDevices.mockResolvedValue([{ id: "native-device", fcmToken: "native-token", platform: "ANDROID", userId: "viewer", platformSessionId: null }]);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: "test-oauth-token", expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ name: "native-message" }));
    vi.stubGlobal("fetch", fetcher);
    const title = "+91 5555551212";
    await expect(sendToConversationViewers("tenant", "conversation", { title, body: "Preview", data: { type: "message" } })).resolves.toMatchObject({ delivered: 1 });
    expect(JSON.parse(fetcher.mock.calls[1][1].body).message.notification).toEqual({ title: "+•• ••••••1212", body: "Preview" });
  });

  it("keeps web push off when the browser and sender projects differ", async () => {
    vi.stubEnv("FIREBASE_WEB_CONFIG_JSON", JSON.stringify({ ...firebaseConfig, projectId: "different-project" }));
    const { getWebPushConfig } = await import("./pushNotification.service");
    expect(getWebPushConfig()).toEqual({ enabled: false });
  });

  it("delivers a generic browser alert to scoped conversation viewers and keeps the native payload", async () => {
    const { sendToConversationViewers } = await import("./pushNotification.service");
    mocks.conversationViewers.mockResolvedValue([{ id: "viewer", maskPhone: false }]);
    mocks.sessionActive.mockResolvedValue(true);
    mocks.findDevices.mockResolvedValue([
      { id: "web-device", fcmToken: "browser-token", platform: "WEB", userId: "viewer", platformSessionId: "active-session" },
      { id: "native-device", fcmToken: "native-token", platform: "ANDROID", userId: "viewer", platformSessionId: null },
    ]);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: "test-oauth-token", expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ name: "browser-message" }))
      .mockResolvedValueOnce(Response.json({ name: "native-message" }));
    vi.stubGlobal("fetch", fetcher);
    const payload = {
      title: "Customer name",
      body: "Private message preview",
      data: { type: "message", conversationId: "conversation", contactId: "contact", messageId: "message" },
    };

    await expect(sendToConversationViewers("tenant", "conversation", payload))
      .resolves.toEqual({ delivered: 2, failed: 0, prunedTokens: 0 });
    expect(mocks.findDevices).toHaveBeenCalledWith({
      where: { tenantId: "tenant", userId: { in: ["viewer"] } },
      select: { id: true, fcmToken: true, platform: true, userId: true, platformSessionId: true },
    });
    expect(mocks.sessionActive).toHaveBeenCalledTimes(1);
    expect(mocks.sessionActive).toHaveBeenCalledWith("active-session", "viewer");
    const endpoint = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
    expect(fetcher.mock.calls[1][0]).toBe(endpoint);
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({ message: {
      token: "browser-token",
      data: { kind: "nexaflow-browser-notification", type: "message", title: "Nexa Flow", body: "You have a new WhatsApp message." },
      webpush: { headers: { TTL: "300" } },
    } });
    expect(fetcher.mock.calls[2][0]).toBe(endpoint);
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ message: {
      token: "native-token",
      notification: { title: payload.title, body: payload.body },
      data: payload.data,
      android: { priority: "high" },
      apns: { headers: { "apns-priority": "10" }, payload: { aps: { sound: "default" } } },
    } });
  });

  it("suppresses stale split browser bindings and still delivers to non-split browser registrations", async () => {
    const { sendToConversationViewers } = await import("./pushNotification.service");
    mocks.conversationViewers.mockResolvedValue([{ id: "viewer", maskPhone: false }]);
    mocks.sessionActive.mockResolvedValue(false);
    mocks.findDevices.mockResolvedValue([
      { id: "stale-web", fcmToken: "stale-token", platform: "WEB", userId: "viewer", platformSessionId: "ended-session" },
      { id: "local-web", fcmToken: "local-token", platform: "WEB", userId: "viewer", platformSessionId: null },
    ]);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: "test-oauth-token" }))
      .mockResolvedValueOnce(Response.json({ name: "browser-message" }));
    vi.stubGlobal("fetch", fetcher);

    await expect(sendToConversationViewers("tenant", "conversation", { title: "Chat", body: "Text", data: { type: "message" } }))
      .resolves.toEqual({ delivered: 1, failed: 0, prunedTokens: 0 });
    expect(mocks.sessionActive).toHaveBeenCalledTimes(1);
    expect(mocks.sessionActive).toHaveBeenCalledWith("ended-session", "viewer");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetcher.mock.calls[1][1].body).message.token).toBe("local-token");
  });

  it("does not activate legacy unbound WEB tokens when push is configured on split hosts", async () => {
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    vi.stubEnv("API_URL", "https://api.nexadly.com");
    const { sendToConversationViewers } = await import("./pushNotification.service");
    mocks.conversationViewers.mockResolvedValue([{ id: "viewer", maskPhone: false }]);
    mocks.findDevices.mockResolvedValue([
      { id: "legacy-web", fcmToken: "legacy-token", platform: "WEB", userId: "viewer", platformSessionId: null },
    ]);
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);

    await expect(sendToConversationViewers("tenant", "conversation", { title: "Chat", body: "Text", data: { type: "message" } }))
      .resolves.toEqual({ delivered: 0, failed: 0, prunedTokens: 0 });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rolls back a late split-session upsert and leaves native registration unbound", async () => {
    const { registerDevice } = await import("./pushNotification.service");
    mocks.sessionActive.mockResolvedValue(false);
    const txUpsert = vi.fn().mockResolvedValue({ id: "browser-device" });
    mocks.transaction.mockImplementation((write) => write({ userDevice: { upsert: txUpsert } }));
    const device = { userId: "viewer", tenantId: "tenant", fcmToken: "browser-token", platformSessionId: "ended-session" };

    await expect(registerDevice({ ...device, platform: "WEB" })).rejects.toMatchObject({ statusCode: 401 });
    expect(txUpsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ platformSessionId: "ended-session", platform: "WEB" }),
    }));
    expect(mocks.upsertDevice).not.toHaveBeenCalled();
    expect(mocks.sessionActive).toHaveBeenCalledTimes(1);
    expect(mocks.sessionActive).toHaveBeenCalledWith("ended-session", "viewer");

    await registerDevice({ ...device, platform: "IOS" });
    expect(mocks.upsertDevice).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ platformSessionId: null, platform: "IOS" }),
    }));
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
  });

  it("scopes status and revocation to the caller's browser session, device and tenant", async () => {
    const { isWebPushDeviceRegistered, unregisterWebPushDevice } = await import("./pushNotification.service");
    mocks.findDevice.mockResolvedValue({ id: "device" });
    mocks.deleteDevices.mockResolvedValue({ count: 1 });
    const scope = { userId: "viewer", tenantId: "tenant", fcmToken: "browser-token", platformSessionId: "old-session" };
    const where = { ...scope, platform: "WEB" };

    await expect(isWebPushDeviceRegistered(scope)).resolves.toBe(true);
    await expect(unregisterWebPushDevice(scope)).resolves.toBe(1);
    expect(mocks.findDevice).toHaveBeenCalledWith({ where, select: { id: true } });
    expect(mocks.deleteDevices).toHaveBeenCalledWith({ where });
  });
});
