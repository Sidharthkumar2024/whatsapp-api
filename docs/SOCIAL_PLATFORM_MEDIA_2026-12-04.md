# Social Publishing media — 4 December 2026

## Current capability contract

| Destination | Implemented formats | Important boundary |
|---|---|---|
| Facebook Page | Text feed, one photo, video | `/videos` is a video path; an explicit Facebook Reel publisher is still separate. |
| Instagram professional account | JPEG image, MP4 Reel | A text-only post is unavailable; the worker polls its accepted media container. |
| LinkedIn authenticated member | Text, one photo, one MP4 video | No LinkedIn Reel, organization selector, article builder or multi-image carousel is introduced. |
| YouTube authorized channel | MP4 upload with title, description, visibility, audience and category | Existing private storage and token-refresh flow stay intact; no text/photo Community post or artificial Shorts switch. |
| X / TikTok | No live publisher | Existing account history stays readable; publishing remains explicitly unavailable. |

Official requirements were checked on 4 December 2026:
[LinkedIn Posts](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api?view=li-lms-2026-08),
[Images](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api?view=li-lms-2026-08),
[Videos](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api?view=li-lms-2026-08),
[image upload authorization](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/vector-asset-api?view=li-lms-2026-08#upload-the-image),
[Instagram publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing),
[Facebook video](https://developers.facebook.com/documentation/video-api/guides/publishing), and
[YouTube videos](https://developers.google.com/youtube/v3/docs/videos).
LinkedIn provides organic text/image/video posts with member write permission.
Image initialization, authenticated binary upload and Posts creation use the
existing exact member identity. The member write scope cannot GET a versioned
Images resource; a photo post receipt confirms acceptance while LinkedIn may
still process its image. Videos use initialized byte ranges, upload ETags,
finalization and an owner-checked AVAILABLE status before Posts creation.
Signed video upload URLs receive no OAuth header. LinkedIn's MP4 specification
includes a minimum 75 KB size and 3-second duration; this app retains its
smaller 16 MB upload cap. Provider processing checks duration/codec eligibility.

## Implementation and safety

No database migration is needed: FEED represents LinkedIn text or one photo;
VIDEO represents one MP4. Existing title/caption, scheduling, target and result
fields remain. A LinkedIn post has one verified member account, up to 3,000
Unicode characters and optional 120-character media title. LinkedIn's existing
connector has an expiring access token without an issued refresh credential;
scheduling beyond that expiry requires reconnection rather than a fake refresh.

LinkedIn uploads are normalized JPEG or checked MP4 bytes stored under a
dedicated private-social tenant directory and opaque workspace reference. Only
the owning workspace's Social managers can fetch a private photo preview. No
arbitrary source URL is downloaded by the LinkedIn adapter. Provider upload
responses are checked for HTTPS host/path, expiry, complete contiguous byte
ranges and ETags before sending bytes. Strong HTTP ETag quotes are removed from
the opaque part IDs sent to video finalization; weak, malformed or empty
receipts stop finalization. New media paths do not change public
Meta media or YouTube's private-video scheme.

The existing single-writer post claim and durable per-target receipt remain.
Video processing saves its provider URN and polls that same upload. Before a
LinkedIn Posts write, active workspace/parent, exact connected author/revision,
token expiry and current publishing claim are checked again. An uncertain Posts
receipt blocks automatic replay. Failed media preparation cannot publish a post;
an operator retry may prepare a new unpublished asset. The general worker also
rejects a suspended workspace/parent before dispatch. Scheduled posts still do
not store their initiating actor, so queued per-actor revocation requires a
separate additive model decision; it is not claimed complete here.

## Acceptance status

Product source is frozen for independent review and the shared build. There are
160 passing focused API/storage/adapter checks across 15 relevant files: 93 core
checks, 50 existing provider/OAuth checks and 17 media-route checks. One initial
media-route run hit the existing 5-second GIF-upload test timeout; the complete
17-case isolated rerun passed without changing timing thresholds or product
limits. The new private LinkedIn upload/preview route case passed both runs.
The quoted multipart ETag correction has its own 37-case LinkedIn rerun (27
media cases and ten existing text cases). These totals are across focused runs,
not a single full-suite execution. Focused web ESLint and whitespace checks pass.

On compiled build `n9B8z7BJKZaobvAmEPMxw`, **21 / 21 browser cases passed** with
one worker in 22.3 seconds, with zero skipped, unexpected, flaky or runner-error
results. This includes the three new LinkedIn media cases (photo/title save and
authenticated private preview after reload; private MP4 schedule/processing;
foreign upload refusing save while preserving content) and existing Social
video, publishing, editing, calendar and location suites. An initial 20 / 21 run
exposed a label-selector mismatch after a textarea rerender; the DOM already
contained the preserved caption. Switching that assertion to the textbox's
accessible role/name passed all three new cases and the full focused slice,
without a product change. Independent source review cleared private storage,
upload/claim and PROCESSING/UNKNOWN boundaries after the quoted-ETag correction.

[Durable browser evidence](../outputs/social-platform-media-2026-12-04/verification.json)
and the inspected [photo composer](../outputs/social-platform-media-2026-12-04/linkedin-photo-composer.png)
and [video composer](../outputs/social-platform-media-2026-12-04/linkedin-video-composer.png)
are local fixtures. The tiny JPEG and header-only MP4 demonstrate controls and
saved state; they do not demonstrate real video playback, codec acceptance or
provider delivery. The sticky header is hidden only during the long element
captures to avoid an artifact overlay. Root owns final combined type/build
acceptance. Existing guarded PostgreSQL integration fixtures were adjusted for the new active-tenant
requirement but were not executed in this slice yet.

No real connected account, provider token, live post, public publishing,
production deployment or schema mutation has been used. Source-only adapter
tests are not live delivery proof. Integration risk is high at the provider and
private-media boundaries until the combined checks and eventual real-account
acceptance are complete. Rollback reverts/disables these new app entry points
while retaining private uploads and historical post receipts; no data drop is
required.
