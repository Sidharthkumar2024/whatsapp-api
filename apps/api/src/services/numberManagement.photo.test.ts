import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ creds: vi.fn(), app: vi.fn(), health: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {} }));
vi.mock("./wabaNumber.service", () => ({ resolveNumberCredentials: m.creds, checkNumberHealth: m.health }));
vi.mock("./platformSettings.service", () => ({
  getMetaAppCredentials: m.app, getApiUrl: () => "https://api.example.test",
  isConfiguredMetaId: (value: unknown) => typeof value === "string" && /^\d+$/.test(value),
}));
vi.mock("./whatsappTemplate.service", () => ({ isAuthenticationTemplate: () => false, normalizeHeaderType: (value: string) => value }));
import { updateNumberPhoto } from "./numberManagement.service";

const phone = "1494792823717962", otherPhone = "2222222222222", token = "private-number-token-fixture", otherToken = "foreign-private-token-fixture";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlWQAAAAASUVORK5CYII=", "base64");
const handle = "123456:fixture-photo-handle";
let fetcher: ReturnType<typeof vi.spyOn>;
const json = (status: number, body: unknown) => Response.json(body, { status });
function upload() {
  fetcher.mockResolvedValueOnce(json(200, { id: "upload:fixture-session" }))
    .mockResolvedValueOnce(json(200, { h: handle }));
}
function currentStatus(status = "PENDING", id = phone) { fetcher.mockResolvedValueOnce(json(200, { id, status })); }
function run() { return updateNumberPhoto("tenant-a", "number-a", png, "image/png"); }
function profilePosts() { return fetcher.mock.calls.filter(([url, options]) => String(url).endsWith("/whatsapp_business_profile") && options?.method === "POST"); }
async function errorMessage(action: Promise<unknown>, expected: string, status: number) {
  const error = await action.catch(e => e);
  expect(error).toMatchObject({ statusCode: status, message: expect.stringContaining(expected) });
  expect(error.message).not.toContain(token); expect(error.message).not.toContain(otherToken); expect(error.message).not.toContain(handle);
  return error.message as string;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.creds.mockImplementation(async (tenantId, id) => tenantId === "tenant-a" && id === "number-a"
    ? { phoneNumberId: phone, accessToken: token, status: "ACTIVE" } : null);
  m.app.mockResolvedValue({ appId: "123456789" });
  fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected provider call in the isolated photo fixture"));
});
afterEach(() => fetcher.mockRestore());

describe("number profile photo: actual resumable upload and scoped provider I/O", () => {
  it("uses only the selected number credential, rechecks it before one photo POST, and reads that exact phone", async () => {
    upload(); fetcher.mockResolvedValueOnce(json(200, { success: true }))
      .mockResolvedValueOnce(json(200, { data: [{ about: "Fixture", vertical: "OTHER", profile_picture_url: "https://example.test/photo.png" }] }));
    expect(await run()).toMatchObject({ about: "Fixture", profilePictureUrl: "https://example.test/photo.png" });
    expect(m.creds.mock.calls).toEqual([["tenant-a", "number-a"], ["tenant-a", "number-a"]]);
    expect(fetcher).toHaveBeenCalledTimes(4);
    const [start, binary, photo, readback] = fetcher.mock.calls;
    expect(String(start[0])).toMatch(/\/123456789\/uploads\?/);
    expect(start[1]).toMatchObject({ method: "POST", headers: { Authorization: `Bearer ${token}` }, redirect: "error" });
    expect(binary[1]).toMatchObject({ method: "POST", headers: { Authorization: `OAuth ${token}`, file_offset: "0", "Content-Type": "image/png" }, redirect: "error" });
    expect(photo[0]).toMatch(new RegExp(`/${phone}/whatsapp_business_profile$`));
    expect(JSON.parse(photo[1]!.body as string)).toEqual({ messaging_product: "whatsapp", profile_picture_handle: handle });
    expect(String(readback[0])).toContain(`/${phone}/whatsapp_business_profile?`);
    expect(readback[1]?.headers).toEqual({ Authorization: `Bearer ${token}` });
    for (const [url] of fetcher.mock.calls) { expect(String(url)).not.toContain(token); expect(String(url)).not.toContain(otherPhone); }
  });

  it.each(["foreign-tenant", "foreign-number"])("refuses %s before any provider upload", async mode => {
    await errorMessage(updateNumberPhoto(mode === "foreign-tenant" ? "other-tenant" : "tenant-a", mode === "foreign-number" ? "other-number" : "number-a", png, "image/png"), "Number not found", 404);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("refuses disabled and missing credentials before upload", async () => {
    m.creds.mockResolvedValueOnce({ status: "DISABLED", phoneNumberId: phone, accessToken: token });
    await errorMessage(run(), "disconnected", 400);
    m.creds.mockResolvedValueOnce({ status: "ACTIVE", phoneNumberId: phone, accessToken: null });
    await errorMessage(run(), "Connect this number", 400); expect(fetcher).not.toHaveBeenCalled();
  });
  it.each(["wrong-magic", "oversize", "mime"])("validates %s before credential lookup or upload", async mode => {
    await expect(updateNumberPhoto("tenant-a", "number-a", mode === "oversize" ? Buffer.alloc(5 * 1024 * 1024 + 1) : mode === "wrong-magic" ? Buffer.from("not png") : png, mode === "mime" ? "image/gif" : "image/png")).rejects.toMatchObject({ statusCode: 400 });
    expect(m.creds).not.toHaveBeenCalled(); expect(fetcher).not.toHaveBeenCalled();
  });
  it("requires a configured app before upload", async () => {
    m.app.mockResolvedValue({ appId: "unconfigured" }); await errorMessage(run(), "Meta App ID", 400); expect(fetcher).not.toHaveBeenCalled();
  });
  it.each(["phone", "token", "disabled"])("stops the final photo write if the %s changes during upload", async kind => {
    upload(); m.creds.mockResolvedValueOnce({ phoneNumberId: phone, accessToken: token, status: "ACTIVE" })
      .mockResolvedValueOnce({ phoneNumberId: kind === "phone" ? otherPhone : phone, accessToken: kind === "token" ? otherToken : token, status: kind === "disabled" ? "DISABLED" : "ACTIVE" });
    await errorMessage(run(), kind === "disabled" ? "disconnected" : "connection changed", kind === "disabled" ? 400 : 409);
    expect(profilePosts()).toHaveLength(0); expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([190, 10, 200, 133010, 80007])("returns safe actionable guidance for Meta code %i", async code => {
    upload(); fetcher.mockResolvedValueOnce(json(code === 80007 ? 429 : 400, { error: { code, message: token + handle + otherToken } }));
    const expected = code === 190 ? "access credentials" : code === 133010 ? "not registered" : code === 80007 ? "limited" : "permission";
    await errorMessage(run(), expected, code === 80007 ? 429 : 400); expect(profilePosts()).toHaveLength(1); expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("adds confirmed Pending setup context after a rejected profile write without exposing provider text", async () => {
    upload(); fetcher.mockResolvedValueOnce(json(400, { error: { code: 100, message: token + otherToken } })); currentStatus();
    await errorMessage(run(), "Pending at Meta", 400); expect(profilePosts()).toHaveLength(1);
    expect(fetcher.mock.calls[3][0]).toContain(`/${phone}?fields=id,status`);
    expect(fetcher.mock.calls[3][1]).toMatchObject({ method: "GET", headers: { Authorization: `Bearer ${token}` } });
  });
  it("does not use another phone's Pending status as rejection guidance", async () => {
    upload(); fetcher.mockResolvedValueOnce(json(400, { error: { code: 100, message: token } })); currentStatus("PENDING", otherPhone);
    expect(await errorMessage(run(), "did not confirm", 502)).not.toContain("Pending");
  });
  it("does not diagnose generic Meta code0 as invalid credentials", async () => {
    upload(); fetcher.mockResolvedValueOnce(json(400, { error: { code: 0, message: token } })); currentStatus("CONNECTED");
    const message = await errorMessage(run(), "did not confirm", 502);
    expect(message).toContain("Meta code 0"); expect(message).not.toContain("access credentials"); expect(message).not.toContain("Reconnect");
  });
  it.each(["missing", "malformed"])("preserves uncertain HTTP200 %s success even when the current number is Pending", async kind => {
    upload(); fetcher.mockResolvedValueOnce(kind === "malformed" ? new Response("not JSON", { status: 200 }) : json(200, {})); currentStatus();
    const message = await errorMessage(run(), "did not confirm", 400);
    expect(message).toContain("Pending at Meta"); expect(message).toContain("Reload the profile and check Connection");
    expect(message).not.toContain("did not accept"); expect(message).not.toContain("rejected"); expect(profilePosts()).toHaveLength(1);
  });
  it.each([false, "true", undefined])("requires explicit boolean success, not %s", async success => {
    upload(); fetcher.mockResolvedValueOnce(json(200, { success })); currentStatus("CONNECTED");
    await errorMessage(run(), "did not confirm", 502); expect(profilePosts()).toHaveLength(1);
  });
  it("does not accept a mixed error and success response", async () => {
    upload(); fetcher.mockResolvedValueOnce(json(200, { success: true, error: { code: 190, message: token } }));
    await errorMessage(run(), "access credentials", 400);
  });
  it("preserves uncertainty after a lost final-write response and never retries it", async () => {
    upload(); fetcher.mockRejectedValueOnce(new Error(token + otherToken));
    const message = await errorMessage(run(), "check whether it changed", 502); expect(message).not.toContain("rejected");
    expect(profilePosts()).toHaveLength(1); expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("reports accepted write plus failed readback distinctly, without suggesting a rejected write or exposing its error", async () => {
    upload(); fetcher.mockResolvedValueOnce(json(200, { success: true }))
      .mockResolvedValueOnce(json(400, { error: { message: token + otherToken + handle } }));
    const message = await errorMessage(run(), "Meta accepted the photo", 502); expect(message).toContain("Reload the profile"); expect(message).not.toContain("rejected");
    expect(profilePosts()).toHaveLength(1); expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it.each(["session", "binary"])("gives photo/Pending guidance for rejected %s upload without writing the profile", async step => {
    if (step === "binary") fetcher.mockResolvedValueOnce(json(200, { id: "upload:fixture-session" }));
    fetcher.mockResolvedValueOnce(json(400, { error: { message: token } })); currentStatus();
    await errorMessage(run(), "Pending at Meta", 400); expect(profilePosts()).toHaveLength(0);
  });
});
