# Facebook and Instagram connection (posts and messages)

The customer can connect a Facebook Page or its linked professional Instagram account through Facebook Login, then select one publishing asset explicitly. Typed access tokens are refused (ADR-122). The same sign-in has two purposes: `publish` writes a `SocialAccount` for posts, and `inbox` connects Messenger or Instagram messages. Neither connects a WhatsApp number or a billing credit line.

## Platform setup

- Use the existing platform Meta App ID and encrypted App Secret from Super Admin platform settings; environment fallbacks are `META_APP_ID` and `META_APP_SECRET`.
- Set the canonical HTTPS `API_URL` and `WEB_URL`. The callback is derived from the API origin, and return pages are restricted to `/social`, `/channels` and `/instagram` on the configured web origin.
- Register the exact Facebook Login redirect URI. For the Nexadly split deployment it is `https://api.nexadly.com/api/v1/social/meta/oauth/callback`. This differs from the WhatsApp webhook URL.
- API CORS must allow the configured web origin with credentials. The authenticated start request includes credentials so the browser saves the API-origin, HttpOnly, Secure, SameSite=Lax `__Host-` binding cookie. HTTPS callbacks ignore an unprefixed substitute. The development cookie is accepted only for local HTTP outside production.
- Redis must be available for the ten-minute connection attempt. Existing production token encryption must be configured. No schema migration is required for this flow.
- The appropriate Meta app products, allowed usage, Advanced Access/App Review, business verification, privacy and data-deletion requirements must be satisfied for the customers being onboarded. A configured app is not proof of Meta approval. Development-mode access remains subject to Meta app-role and test-account restrictions.

The authorization endpoint is `https://www.facebook.com/v25.0/dialog/oauth`, with a validated `META_GRAPH_VERSION` override if configured. Provider requests stay on `graph.facebook.com`; redirects and provider-supplied pagination destinations are rejected.

## Requested permissions

| Selected publishing platform | Requested permissions |
| --- | --- |
| Facebook Page | `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` |
| Messenger inbox | `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `pages_messaging`; optional for comment rules: `pages_read_user_content`, `pages_manage_engagement` |
| Instagram inbox | `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `instagram_basic`, `instagram_manage_messages`; optional for comment rules: `instagram_manage_comments` |
| Instagram through Facebook Login | `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `instagram_basic`, `instagram_content_publish` |

The Facebook permissions support the implemented text, photo and ordinary video Page publishing adapter. The current [Video API publishing guide](https://developers.facebook.com/documentation/video-api/guides/publishing) and [Page Videos endpoint requirements](https://developers.facebook.com/docs/graph-api/reference/page/videos/) list these three permissions for ordinary Page videos and require the token's user to have the Page's `CREATE_CONTENT` task. `publish_video` is a live-streaming permission in the current [permissions reference](https://developers.facebook.com/documentation/development/permissions); this integration has no live-video workflow and does not request it. The Instagram permissions support the implemented `graph.facebook.com` adapter and its Page-linked professional account. They do not use Instagram Login's separate `instagram_business_*` permission family. The flow requests no Ads, messaging, comment-moderation or WhatsApp scopes.

Discovery checks that the user token belongs to the configured Meta app, remains valid, and has all requested grants. A Page must be returned by that user's `/me/accounts` with a content-management task. Instagram must be linked to that Page through `instagram_business_account`, which Meta fills only for professional accounts (it has no `account_type` field). Granular target restrictions, where supplied by Meta, must include the candidate asset. All checks run again before an explicit selection is saved.

## API contract

All routes below use `/api/v1/social/meta/oauth`. All authenticated requests require tenant scope and `SOCIAL_MANAGE` for posts or `TEAM_MANAGE` for messages. Start and selection reject impersonation.

| Method and path | Request / response |
| --- | --- |
| `GET /readiness` | `{configured, missing, callbackUrl}`; configuration presence only |
| `POST /start` | Body `{platform: "FACEBOOK" \| "INSTAGRAM", returnTo?: "social" \| "channels" \| "instagram", purpose?: "publish" \| "inbox"}`; returns `{authorizationUrl, attemptId, expiresInSeconds: 600}` and sets the browser binding cookie |
| `GET /callback` | Public Meta callback; consumes browser-bound state once and redirects to the allowlisted return page with `metaConnect=<attemptId>` |
| `GET /attempts/:id` | Returns `{status, platform, assets, error?, accountId?}` for the original tenant, user and auth session only |
| `POST /attempts/:id/select` | Body `{assetId}`; saves just that verified asset and returns `{accountId, platform, externalId}` |

Successful JSON responses use the existing `{success: true, data: ...}` envelope. Attempt status is `PENDING`, `SELECT_ASSET`, `ERROR` or `CONNECTED`. Assets expose only `{id, name, pageId, pageName}`. An invalid callback returns `/social?metaConnectError=1`. Provider error messages, OAuth codes, credentials and browser nonces are never returned to the customer. Callback query strings are excluded from request logs.

Connection state binds the tenant, user, auth-session version, platform session, selected publishing purpose and current app configuration. Both callback and finalization are one-use. Tokens are encrypted in transient Redis storage and in the selected database record. Actor status, role, platform operator policy, parent-account status, the existing `social_scheduling` product entitlement, channel access, plan capacity, app identity, grants and asset access are checked before persistence. A guarded exact-asset refresh cannot update another tenant or a different account. An ambiguous duplicate is rejected. The account save and credential-free audit share one database transaction; a later Redis status failure cannot turn that committed save into a failed response.

WhatsApp Embedded Signup continues to use the existing direct customer-to-Meta payment model. This publishing connector does not assign, share or activate a Nexadly credit line.

## Messages

After an account is chosen for messages, the API subscribes its Page to this app (`POST /{page-id}/subscribed_apps`), keeps the fields already subscribed, and only then saves the account. The person needs a Page role that can moderate. An account already used by another workspace is refused, because incoming events are matched by account ID. The platform operator still sets the app-level webhook address, verify token and fields once in the Meta app.

## Verification boundary

Isolated service and HTTP tests cover browser/tenant/session binding, expiry and replay, declined or missing grants, wrong app tokens, revoked or unowned assets, current role and plan checks, explicit selection, encrypted tokens, response bounds and safe errors. Existing manual Social account tests remain part of the focused run. These checks do not establish live Meta approval, customer onboarding, or successful provider publishing; those require the configured app and an authorized real account after deployment.
