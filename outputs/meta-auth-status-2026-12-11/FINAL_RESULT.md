# WhatsApp send authentication error — verified release

The shared Meta send boundary fix is DEPLOYED and independently verified. A real own-test send returned provider Authentication Error as HTTP401 while Safari remained signed in; quick reply insertion worked. The adapter now reports Meta credential/permission rejections as an actionable connection failure rather than forwarding a portal-auth status. This does not establish or fix every reported unexpected logout.

126 focused tests, API no-emit typecheck and lint passed. Root reran44 installer guards; independent source and installer reviews approved. Exact live preflight passed. The actual built image passed8 compiled-provider checks with network disabled and synthetic responses, before live cutover. API and one worker share the new image;31 runtime proofs pass; web/Caddy/APKs/environment remain verified. Repeating the installer returned ALREADY_DEPLOYED_AND_VERIFIED. Public API/customer/login return200; anonymous Inbox remains401.

Unused build cache was removed after verification: disk free181.50→184.86 GiB, build cache0B, services and images unchanged. No volume, customer data or rollback image was removed.

Remaining: stored WhatsApp test credentials are invalid; no token renewal or additional real provider send occurred. Genuine form publication/submission, live chatbot acceptance, Chrome/Meta external login refusal, physical Android alerts and review video/upload remain unverified. Four draft forms and response/trigger services passed57 additional offline tests, which are not provider acceptance. Corporate website revamp, animation and SEO remain the explicitly last task.

Source and regression test are on the private delivery branch. See production-result.json, post-deploy-verification.json, root-live-preflight.json and post-build-cache-cleanup.json for proof.
