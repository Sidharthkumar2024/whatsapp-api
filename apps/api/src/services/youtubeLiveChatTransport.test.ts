import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inspectYouTubeLiveVideo, listYouTubeLiveChatMessages, sendYouTubeLiveChatText } from "./youtubeLiveChatTransport";
const fetcher = vi.fn(), channel = `UC${"a".repeat(22)}`, visitor = `UC${"b".repeat(22)}`, video = "video000001", chat = "owned-live-room";
vi.mock("./flow/flowHttp", () => ({ requestPublicBytes: async (url: string, options: { beforeRequest?: () => Promise<void> }) => { await options.beforeRequest?.(); const response = await fetch(url, options); return { status: response.status, body: Buffer.from(await response.arrayBuffer()) }; } }));
const respond = (body: unknown, status = 200) => Response.json(body, { status });
const owned = () => ({ items: [{ id: video, snippet: { channelId: channel, title: "Our live video" }, status: { madeForKids: false }, liveStreamingDetails: { activeLiveChatId: chat } }] });
const message = (id = "incoming", owner = visitor) => ({ id, snippet: { liveChatId: chat, type: "textMessageEvent", publishedAt: "2026-12-05T10:00:00Z", authorChannelId: owner, textMessageDetails: { messageText: "price please" } }, authorDetails: { channelId: owner } });
beforeEach(() => { vi.resetAllMocks(); vi.stubGlobal("fetch", fetcher); }); afterEach(() => vi.unstubAllGlobals());
describe("bounded exact-room YouTube live chat transport", () => {
  it("verifies the selected owned active video without listing or creating streams", async () => {
    fetcher.mockResolvedValueOnce(respond(owned()));
    await expect(inspectYouTubeLiveVideo("private-token", video, channel)).resolves.toMatchObject({ videoId: video, channelId: channel, liveChatId: chat });
    const url = new URL(fetcher.mock.calls[0][0]); expect(url.origin).toBe("https://youtube.googleapis.com"); expect(url.pathname).toBe("/youtube/v3/videos"); expect(url.searchParams.get("id")).toBe(video);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ headers: { Authorization: "Bearer private-token" }, redirect: "error" }); expect(url.search).not.toContain("private-token");
  });
  it.each(["foreign", "ended", "kids", "no-chat"])("rejects unavailable broadcast: %s", async mode => {
    const body = owned(); if (mode === "foreign") body.items[0].snippet.channelId = visitor;
    if (mode === "kids") body.items[0].status.madeForKids = true;
    if (mode === "no-chat") body.items[0].liveStreamingDetails.activeLiveChatId = "";
    fetcher.mockResolvedValueOnce(respond(mode === "ended" ? { items: [{ ...body.items[0], liveStreamingDetails: { actualEndTime: "2026-12-05T10:01:00Z" } }] } : body));
    await expect(inspectYouTubeLiveVideo("t", video, channel)).rejects.toBeInstanceOf(Error); expect(fetcher).toHaveBeenCalledOnce();
  });
  it("retains provider cursor/interval and admits only foreign-author text in the exact room", async () => {
    fetcher.mockResolvedValueOnce(respond({ items: [message(), message("own", channel), { ...message("system"), snippet: { ...message().snippet, type: "pollEvent" } }], nextPageToken: "next-cursor", pollingIntervalMillis: 15_500 }));
    const result = await listYouTubeLiveChatMessages("token", chat, channel, "old-cursor");
    expect(result.items).toHaveLength(1); expect(result.items[0].messageId).toBe("incoming"); expect(result.nextPageToken).toBe("next-cursor"); expect(result.pollingIntervalMillis).toBe(15_500);
    const url = new URL(fetcher.mock.calls[0][0]); expect(url.searchParams.get("liveChatId")).toBe(chat); expect(url.searchParams.get("pageToken")).toBe("old-cursor"); expect(url.searchParams.get("maxResults")).toBe("200");
  });
  it("rejects a mixed-room response instead of ingesting foreign chat messages", async () => {
    fetcher.mockResolvedValueOnce(respond({ items: [{ ...message(), snippet: { ...message().snippet, liveChatId: "foreign" } }], nextPageToken: "next", pollingIntervalMillis: 1000 }));
    await expect(listYouTubeLiveChatMessages("t", chat, channel)).rejects.toMatchObject({ code: "INVALID" });
  });
  it.each([["liveChatEnded", "ENDED"], ["liveChatDisabled", "DISABLED"], ["quotaExceeded", "QUOTA"], ["forbidden", "ACCESS"]])("distinguishes read failure %s", async (reason, code) => {
    fetcher.mockResolvedValueOnce(respond({ error: { errors: [{ reason }] } }, 403)); await expect(listYouTubeLiveChatMessages("t", chat, channel)).rejects.toMatchObject({ code });
  });
  it("backs off an empty or non-JSON HTTP429 without calling the room invalid", async () => {
    for (const body of [null, "<html>Too many requests</html>"]) {
      fetcher.mockResolvedValueOnce(new Response(body, { status: 429 }));
      await expect(listYouTubeLiveChatMessages("t", chat, channel)).rejects.toMatchObject({ code: "QUOTA" });
    }
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("sends exact approved public text once and validates the room, author and text receipt", async () => {
    const text = "Approved response"; fetcher.mockResolvedValueOnce(respond({ ...message("sent", channel), snippet: { ...message("sent", channel).snippet, textMessageDetails: { messageText: text } } }));
    await expect(sendYouTubeLiveChatText("token", chat, text, channel)).resolves.toEqual({ status: "SENT", providerReplyId: "sent" });
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ snippet: { liveChatId: chat, type: "textMessageEvent", textMessageDetails: { messageText: text } } }); expect(fetcher).toHaveBeenCalledOnce();
  });
  it.each(["timeout", "wrong-room", "wrong-author", "malformed", "server", "throttle"])("records %s as unknown without retry", async mode => {
    if (mode === "timeout") fetcher.mockRejectedValueOnce(new Error("network interrupted"));
    else fetcher.mockResolvedValueOnce(respond(mode === "malformed" ? {} : { ...message("sent", mode === "wrong-author" ? visitor : channel), snippet: { ...message("sent", channel).snippet, authorChannelId: mode === "wrong-author" ? visitor : channel, liveChatId: mode === "wrong-room" ? "foreign" : chat, textMessageDetails: { messageText: "Approved" } } }, mode === "server" ? 500 : mode === "throttle" ? 429 : 200));
    await expect(sendYouTubeLiveChatText("t", chat, "Approved", channel)).resolves.toMatchObject({ status: "UNKNOWN" }); expect(fetcher).toHaveBeenCalledOnce();
  });
  it("opens no POST if the final policy/account guard is revoked", async () => {
    const guard = vi.fn().mockRejectedValue(new Error("policy changed")); await expect(sendYouTubeLiveChatText("t", chat, "Approved", channel, guard)).rejects.toThrow("policy changed"); expect(fetcher).not.toHaveBeenCalled();
  });
});
