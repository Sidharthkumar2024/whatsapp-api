# Browser inactivity, navigation loading and Android preview

Browser workspaces expire after ten minutes without activity and show a warning during the final minute. Continuing the session preserves unfinished work. Ordinary API requests, realtime traffic and background polling do not extend the deadline. A connected WhatsApp call owned by the current browser counts as ongoing work, including while its operator uses another tab.

Canonical portal sessions use a server-side Redis inactivity lease shared by the configured login, workspace, inbox and partner origins. An expired lease cannot be renewed by a delayed activity request. Temporary session checks hide and lock protected content while preserving its state; a confirmed expired or replaced account discards the old account's content. Browser logout protection also covers interrupted revocation and sibling-origin navigation.

`WEB_SESSION_IDLE_MINUTES` defaults to `10` and accepts integers from `5` through `10`. No production environment change or database migration is required. Existing browser sessions receive one bounded migration grace period. Native Android bearer authentication keeps its existing policy. Legacy and custom-domain bearer browser sessions have client inactivity enforcement and refresh revocation; an already issued bearer access token retains its existing server expiry.

The route fallback and pending navigation links share a compact, accessible loading icon. The icon follows the actual navigation lifecycle, retains a spoken status label and respects reduced-motion preferences.

The web download pointer selects Android preview `0.2.10`, package `com.nexaflow.ai.preview`, version code `11`. The exact previously verified APK is used without rebuilding it. Publish and verify that artifact before deploying the web pointer. It uses the existing preview certificate; production signing, Play Store publication and physical-device audio acceptance are separate from this release.

The release changes twelve runtime source paths. It preserves the database schema, catalog, financial records, environment, worker and provider activation flags. Its source-only preparation is not evidence of deployment or Meta approval. Restore the matched previous API and web images together when rolling back the browser session policy; retain the source snapshot and security lease data.

Exact source fingerprints, completed checks and deployment status are recorded in `source-evidence.json` when the final candidate is frozen. Company documents and credentials are excluded from this source release.
