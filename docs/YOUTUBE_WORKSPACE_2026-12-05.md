# YouTube workspace — 5 December 2026

Three distinct workflows are exposed at `/youtube`. Provider setup, customer
consent and runtime acceptance remain separate from local implementation.

| Workflow | Existing/new implementation | Honest boundary |
|---|---|---|
| Videos and Shorts | Existing encrypted OAuth, private MP4 upload and Social draft/schedule/publish flow; the new workspace deep-links the owned YouTube account into the VIDEO composer. | App upload limit remains 16 MB. Shorts use normal video upload; YouTube classifies the uploaded video. No separate Shorts API or promised classification. |
| Video comment chatbot | Existing `/social/comment-replies` rules, matching preview, explicit enablement, public replies and handoff. | `YOUTUBE_COMMENT_REPLIES_ENABLED` remains off unless enabled by the operator; existing upload credentials are insufficient without exact-channel `youtube.force-ssl` re-consent. No YouTube DMs or AI-generated answer claim. |
| Live chat chatbot | New isolated live settings/receipt models, keyword matching, preview, explicit save/enable/stop and history. | `YOUTUBE_LIVE_CHAT_ENABLED` defaults off. Only an owned active video with `activeLiveChatId` can enable. Public text is posted as the connected channel, not as a threaded DM. |

The live workflow verifies the selected video's channel, rejects ended or
made-for-kids broadcasts and never creates, starts or switches a broadcast.
The first bounded read ignores messages older than explicit enablement. It
uses the provider cursor and `pollingIntervalMillis`; no comment webhook is
invented. Replies older than two minutes are handed off, own/system messages
are ignored, and exact/contains keyword rules use approved text up to the app's
200-character cap. There is no generative AI in this keyword slice.

Settings save with a policy revision and actor/account fingerprint. A changed
rule, account, role, permission or paused workspace stops pending work. Each
inbound provider message has one durable receipt and send claim. A separate
per-broadcast daily attempt limit and account-wide ten-second minimum attempt
spacing apply. Failed or uncertain attempts never resend automatically. A
post-start timeout, mismatched receipt or persistence failure is UNKNOWN and
needs native-chat review; marking handled does not send anything. Interrupted
claims become UNKNOWN. Thirty-day retention maintenance also runs while the
provider-effect flag is off.

OAuth reuses the existing encrypted PKCE/browser-bound flow and
`youtube.force-ssl`; live-chat consent is a distinct purpose from comments.
Neither OAuth nor opening a page enables a bot. A live setup requires explicit
channel choice, owned video ID, enabled keyword rules and public-post consent.
The API and UI recheck Social Publishing access and browser/actor boundaries.

Root accepted shared build **`8ZLjXkunC9AjAt0vg1rEI`** with 167/167 related
browser cases, including all 14 YouTube cases. Separate API/intercepted-provider
checks passed 166/166 and real disposable PostgreSQL checks 8/8. Additive
migration fresh/upgrade rehearsals and paused worker registration passed.
Actual normal-login views verify actionable missing-product guidance without
bypassing access. See [shared acceptance and remaining setup](FRESH_MARKETING_CHATBOTS_2026-12-05.md).
No live grant, upload, comment, chat send, stream change or provider flag was
performed during implementation.

Official documentation checked on 5 December 2026:

- [Video upload](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert)
- [Shorts eligibility](https://support.google.com/youtube/answer/15424877)
- [Public comment reply insertion](https://developers.google.com/youtube/data/reference/rest/v3/comments/insert)
- [Active live chat on a video](https://developers.google.com/youtube/data/reference/rest/v3/videos)
- [Live message listing and cursor/interval](https://developers.google.com/youtube/data/reference/rest/v3/liveChatMessages/list)
- [Live message insertion and scopes](https://developers.google.com/youtube/data/reference/rest/v3/liveChatMessages/insert)
- [Live message event and author fields](https://developers.google.com/youtube/data/reference/rest/v3/liveChatMessages)

The old and newly indexed `liveBroadcasts.list` reference URLs returned 404 in
this documentation check. This implementation therefore uses the documented
selected-video `activeLiveChatId` field, not guessed broadcast discovery.
