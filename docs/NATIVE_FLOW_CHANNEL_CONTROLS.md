# Visual chatbot channel controls

The 3 December reference creation dialog showed explicit channel choices and
the list showed Channels and Executions. Nexa Flow exposes supported native
connections in the existing editor, using its own components and colors.
WhatsApp remains a separate, initially enabled choice. Native assignments are
off by default; the reference's implicit empty-means-all behavior is not used.

| Control | Actual behavior and verification |
| --- | --- |
| Channels on a saved chatbot | Opens the visual editor's Reply channels panel. The list shows saved enabled channel names, without account credentials. |
| WhatsApp | Explicit independent selection; native assignments never turn it off automatically. Save can create a native-only flow. |
| Instagram / Messenger / Website chat | Lists current owned, accessible connections. Selection does not write. |
| Draft / inactive flow | New native assignments stay disabled until the graph is published and active. Existing assignments can be removed. |
| Unavailable saved connection | Remains visible with a warning and can be removed explicitly. |
| Priority | Whole number 0–1000, lower runs first. Invalid values block Save. |
| Save reply channels | Sends the observed configuration revision. Current graph, connection and permission checks remain on the server. A stale editor gets 409 without overwriting newer choices. |
| Failed Save | Keeps the selection and error visible. Discard restores the saved state; Refresh then reads the latest configuration. |
| Browser account change | Invalidates these controls and prevents an old tab from writing with the new session. |
| Supported content | Uses the capability endpoint to show text/button/media/session limits. WhatsApp-only templates, forms and catalogs remain channel-specific. |

Local acceptance: six Chromium cases cover explicit save/reload, independent
WhatsApp selection, unavailable removal, draft restrictions, stale failure and
discard, priority validation, light/dark mobile layout, capability disclosure and
session change. Twenty-six actual PostgreSQL native-flow cases pass, including
two new competing-editor/stale-empty-replacement checks. Independent source
review found no regression in the component or configuration lock. Existing
runtime receipt, session, ownership and handoff checks remain in force.

These are local implementation checks. No live Instagram/Messenger delivery,
Meta permission approval or production deployment is established by them.
