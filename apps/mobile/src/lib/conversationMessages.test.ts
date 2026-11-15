import { mergeConversationMessages } from "./conversationMessages";

const placeholder = {
  id: "attachment", createdAt: "2026-11-10T01:00:00Z", mediaUrl: null as string | null, mediaType: null as string | null,
};
const attached = { ...placeholder, mediaUrl: "https://example.com/media.jpg", mediaType: "image" };
const queued = { ...placeholder, id: "queued:draft", createdAt: "2026-11-10T01:01:00Z" };
const appended = { ...placeholder, id: "socket-message", createdAt: "2026-11-10T01:02:00Z" };

it("updates an existing attachment and preserves messages added during the fetch", () => {
  expect(mergeConversationMessages([placeholder, queued, appended], [attached, appended]))
    .toEqual([attached, queued, appended]);
});

it("keeps a saved attachment when an earlier request returns a placeholder", () => {
  expect(mergeConversationMessages([attached], [placeholder])).toEqual([attached]);
});

it("inserts newly fetched messages in conversation order", () => {
  expect(mergeConversationMessages([appended], [attached])).toEqual([attached, appended]);
});
