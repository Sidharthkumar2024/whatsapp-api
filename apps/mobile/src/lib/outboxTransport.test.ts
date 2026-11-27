import { api, ApiClientError } from "./api";
import { OutboxNotSentError } from "./outbox";
import { isOutboxAccountCurrent, sendOutboxText } from "./outboxTransport";
import { useAuth } from "../store/auth";

jest.mock("./api", () => ({ api: { postOnce: jest.fn() }, ApiClientError: class extends Error { code: string; status: number; constructor(code: string, status: number, message: string) { super(message); this.code = code; this.status = status; } } }));
jest.mock("../store/auth", () => ({ useAuth: { getState: jest.fn() } }));
jest.mock("@react-native-async-storage/async-storage", () => jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"));
const account = { tenantId: "tenant", userId: "owner" };
const item = { ...account, id: "draft", conversationId: "chat/1", body: "Draft", replyToMessageId: "parent-message", createdAt: new Date().toISOString(), state: "queued" as const };
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useAuth.getState).mockReturnValue({ user: { id: "owner", tenantId: "tenant" }, hydrating: false, signingIn: false } as ReturnType<typeof useAuth.getState>);
  jest.mocked(api.postOnce).mockResolvedValue({ id: "confirmed-message" });
});
it("requires both user and tenant and refuses dispatch during sign-in or hydration", async () => {
  for (const change of [{ user: { id: "other", tenantId: "tenant" } }, { user: { id: "owner", tenantId: "other" } }, { signingIn: true }, { hydrating: true }]) {
    jest.mocked(useAuth.getState).mockReturnValue({ user: { id: "owner", tenantId: "tenant" }, hydrating: false, signingIn: false, ...change } as ReturnType<typeof useAuth.getState>);
    expect(isOutboxAccountCurrent(account)).toBe(false);
    await expect(sendOutboxText(item)).rejects.toBeInstanceOf(OutboxNotSentError);
  }
  expect(api.postOnce).not.toHaveBeenCalled();
});
it("sends the existing server contract once with reply context and a live account guard", async () => {
  await sendOutboxText(item);
  expect(api.postOnce).toHaveBeenCalledWith("/api/v1/conversations/chat%2F1/messages", { body: "Draft", replyToMessageId: "parent-message" }, expect.any(Function));
  const guard = jest.mocked(api.postOnce).mock.calls[0][2];
  expect(guard()).toBe(true);
  jest.mocked(useAuth.getState).mockReturnValue({ user: null } as ReturnType<typeof useAuth.getState>);
  expect(guard()).toBe(false);
});
it("keeps the original signature opt-in when dispatching saved text", async () => {
  await sendOutboxText({ ...item, includeSignature: true });
  expect(api.postOnce).toHaveBeenCalledWith(
    "/api/v1/conversations/chat%2F1/messages",
    { body: "Draft", replyToMessageId: "parent-message", includeSignature: true },
    expect.any(Function),
  );
});
it("distinguishes a known pre-dispatch account change from an ambiguous network error", async () => {
  jest.mocked(api.postOnce).mockRejectedValueOnce(new ApiClientError("ACCOUNT_CHANGED", 0, "Changed"));
  await expect(sendOutboxText(item)).rejects.toBeInstanceOf(OutboxNotSentError);
  const ambiguous = new ApiClientError("UNKNOWN", 0, "Response lost");
  jest.mocked(api.postOnce).mockRejectedValueOnce(ambiguous);
  await expect(sendOutboxText(item)).rejects.toBe(ambiguous);
});

it("holds a malformed success without a server message reference for review", async () => {
  jest.mocked(api.postOnce).mockResolvedValueOnce({});
  await expect(sendOutboxText(item)).rejects.toThrow("did not confirm a message reference");
});
