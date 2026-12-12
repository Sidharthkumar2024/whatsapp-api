## PR REVIEW SUMMARY
**What changed:** Deployed compact AI drafting, navigation loading/pending feedback, compact flow editor, Inbox controls/green Live dot and template category contrast. R2 corrects the loading placeholder landmark.
**Why:** Reduce obstruction and page jumps, expose navigation work, improve theme readability and keep the actual page as the document main.
**Risk level:** LOW presentation/routing feedback; root verified actual web-only deployment and live screens.
**Security notes:** Auth, tenant, permission, provider, credit and send behavior retained. API/worker/Caddy/environment preserved; no credentials included.
**Performance notes:** Earlier loading/pending feedback; no measured backend latency reduction claimed.
**Tests added:** Five actual React SSR/retained homepage regressions,21 UI probe selftests,65 disposable release guard cases,13 transport guards; root live light/dark and desktop/mobile checks. Full repository lint still has existing diagnostics.
**Migration required:** no.
**Rollback plan:** Exact guarded R2 rollback refuses foreign writes; subsequent releases require current-state review. R1 failed attempt is preserved.
**Docs to update:** Source patch/manifest, deployment receipt observation and live UI acceptance are updated.
**Version bump:** patch.
