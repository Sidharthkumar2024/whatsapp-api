import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inspectYouTubeComment, listYouTubeCommentThreads, sendYouTubeCommentReply, verifyYouTubeVideoOwners } from "./socialYouTubeComments";

const fetcher = vi.fn(), channel = `UC${"a".repeat(22)}`, video = "video000001";
vi.mock("./flow/flowHttp", () => ({ requestPublicBytes: async (url: string, options: { beforeRequest?: () => Promise<void> }) => {
  await options.beforeRequest?.(); const response = await fetch(url, options);
  return { status: response.status, body: Buffer.from(await response.arrayBuffer()) };
} }));
const snippet = { textOriginal: "price please", publishedAt: "2026-12-04T10:00:00Z", authorChannelId: { value: "visitor" } };
const thread = { id: "thread-id", snippet: { videoId: video, canReply: true, topLevelComment: { id: "top-comment-id", snippet } } };
const owners = (id = channel, privacy = "public") => ({ items: [{ id: video, snippet: { channelId: id }, status: { privacyStatus: privacy } }] });
const respond = (body: unknown, status = 200) => Response.json(body, { status });
const expected = { commentId: "top-comment-id", threadId: "thread-id", videoId: video };
function preflight(replies: unknown = { items: [] }) {
  fetcher.mockResolvedValueOnce(respond({ items: [{ id: expected.commentId, snippet: { ...snippet, videoId: video } }] }))
    .mockResolvedValueOnce(respond(owners())).mockResolvedValueOnce(respond({ items: [thread] })).mockResolvedValueOnce(respond(replies));
}
beforeEach(() => { vi.resetAllMocks(); vi.stubGlobal("fetch", fetcher); });
afterEach(() => vi.unstubAllGlobals());
describe("bounded own-channel YouTube comment adapter", () => {
  it("preserves top comment and thread identifiers separately, plain text and provider cursor", async () => {
    fetcher.mockResolvedValueOnce(respond({ items: [thread], nextPageToken: "next" }));
    const found = await listYouTubeCommentThreads("token", channel, "cursor");
    expect(found.items[0]).toMatchObject({ ...expected, text: "price please", authorChannelId: "visitor" });
    expect(found.nextPageToken).toBe("next");
    const url = new URL(fetcher.mock.calls[0][0]);
    expect(url.origin).toBe("https://www.googleapis.com"); expect(url.searchParams.get("allThreadsRelatedToChannelId")).toBe(channel);
    expect(url.searchParams.get("order")).toBe("time"); expect(url.searchParams.get("textFormat")).toBe("plainText");
    expect(url.searchParams.get("maxResults")).toBe("50"); expect(url.searchParams.get("pageToken")).toBe("cursor");
    expect(fetcher.mock.calls[0][1]).toMatchObject({ redirect: "error", headers: { Authorization: "Bearer token" } });
  });
  it.each([[channel, "private"], ["foreign", "public"]])("rejects ineligible video ownership %s/%s", async (owner, privacy) => {
    fetcher.mockResolvedValueOnce(respond(owners(owner, privacy)));
    expect((await verifyYouTubeVideoOwners("t", [video], channel)).size).toBe(0);
  });
  it("rechecks exact own video, thread and owner replies before send", async () => {
    preflight(); await expect(inspectYouTubeComment("t", expected, channel)).resolves.toBe("price please");
    const requests = fetcher.mock.calls.map(([url]) => new URL(url));
    expect(requests[0].searchParams.get("id")).toBe("top-comment-id");
    expect(requests[2].searchParams.get("id")).toBe("thread-id");
    expect(requests[3].searchParams.get("parentId")).toBe("top-comment-id");
  });
  it.each([{ items: [{ snippet: { authorChannelId: { value: channel } } }] }, { items: [{ snippet: {} }] }])("hands off native-owner replies or unknown authors", async replies => {
    preflight(replies); await expect(inspectYouTubeComment("t", expected, channel)).resolves.toBeNull();
  });
  it("hands off an excessive reply backlog rather than assuming no human reply", async () => {
    preflight({ items: [], nextPageToken: "two" }); fetcher.mockResolvedValueOnce(respond({ items: [], nextPageToken: "three" }));
    await expect(inspectYouTubeComment("t", expected, channel)).resolves.toBeNull(); expect(fetcher).toHaveBeenCalledTimes(5);
  });
  it("rejects a changed thread identity and never scans another thread", async () => {
    preflight(); fetcher.mockReset();
    fetcher.mockResolvedValueOnce(respond({ items: [{ id: expected.commentId, snippet: { ...snippet, videoId: video } }] }))
      .mockResolvedValueOnce(respond(owners())).mockResolvedValueOnce(respond({ items: [{ ...thread, id: "other-thread" }] }));
    await expect(inspectYouTubeComment("t", expected, channel)).resolves.toBeNull(); expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("distinguishes quota exhaustion from revoked authorization", async () => {
    fetcher.mockResolvedValueOnce(respond({ error: { errors: [{ reason: "quotaExceeded" }] } }, 403));
    await expect(listYouTubeCommentThreads("t", channel)).rejects.toMatchObject({ code: "QUOTA" });
    fetcher.mockResolvedValueOnce(respond({ error: {} }, 403));
    await expect(listYouTubeCommentThreads("t", channel)).rejects.toMatchObject({ code: "ACCESS" });
  });
  it("sends the top-level parent ID once and requires a matching owned reply receipt", async () => {
    fetcher.mockResolvedValueOnce(respond({ id: "reply-id", snippet: { parentId: expected.commentId, authorChannelId: { value: channel } } }));
    await expect(sendYouTubeCommentReply("token", expected.commentId, "Our exact reply", channel)).resolves.toEqual({ status: "SENT", providerReplyId: "reply-id" });
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ snippet: { parentId: expected.commentId, textOriginal: "Our exact reply" } });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it.each(["timeout", "wrong-parent", "server", "throttle"])("never retries an ambiguous POST: %s", async mode => {
    if (mode === "timeout") fetcher.mockRejectedValueOnce(new Error("timeout"));
    else fetcher.mockResolvedValueOnce(respond({ id: "reply", snippet: { parentId: "other", authorChannelId: { value: channel } } }, mode === "server" ? 500 : mode === "throttle" ? 429 : 200));
    await expect(sendYouTubeCommentReply("t", expected.commentId, "Reply", channel)).resolves.toMatchObject({ status: "UNKNOWN" }); expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("records an explicit permission rejection as failed", async () => {
    fetcher.mockResolvedValueOnce(respond({ error: {} }, 403));
    await expect(sendYouTubeCommentReply("t", expected.commentId, "Reply", channel)).resolves.toEqual({ status: "FAILED", reason: "PERMISSION_REJECTED" });
  });
  it("opens no POST when the final post-DNS guard is revoked", async () => {
    const denied = new Error("claim changed"), guard = vi.fn().mockRejectedValue(denied);
    await expect(sendYouTubeCommentReply("t", expected.commentId, "Reply", channel, guard)).rejects.toBe(denied);
    expect(guard).toHaveBeenCalledOnce(); expect(fetcher).not.toHaveBeenCalled();
  });
});
