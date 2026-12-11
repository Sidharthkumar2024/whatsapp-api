# Controlled rollout and actual browser acceptance

No server/CMS record is created by this source task. Defaults hide the four named customer entries even when no record exists.

After a separately reviewed deployment against the latest root baseline:

1. As an authorized SuperAdmin Owner/Operations, open CMS and the Customer menu availability panel. On load it must only read; its reserved record must not appear as a normal website page. Auditors/non-writing roles must have disabled controls, and the server keeps its existing CMS authorization.
2. In an own/test Business Admin and a branded customer's workspace, verify all four default entries are absent from desktop/mobile sidebar, command search and saved pins. The generic Channels Social tile/root quicklinks are hidden; WhatsApp setup/reconnect, Inbox, records and YouTube remain available through normal permissions.
3. In Partner dashboard, the Review usage shortcut is absent when reviewRequests is false. Its authorized reporting/history URL still loads. Product access, branding/domain/theme management remain available to their existing roles.
4. Explicitly save a selected checkbox configuration in the dedicated SuperAdmin editor only when root intends to activate it. Confirm saved/readback status; focus or navigate an existing customer tab and verify discovery changes without redeploy. Verify a hidden product/channel/role permission is not reopened merely by a true presentation checkbox.
5. Simulate a read failure in a controlled own/test browser: four entries return to hidden defaults and no message claims Meta/Google denied permission. Restore the read and focus/navigate to recover. Do not alter real provider credentials for this check.
6. Keep independent `/youtube`, `/social?platform=YOUTUBE` and `/social?platform=LINKEDIN` paths usable where already authorized. Direct tool/history routes remain governed by existing server permissions, not by this visibility policy. Do not send/publish/approve anything solely to verify menu presentation.

Public landing/auth promotions and mobile publication remain separate work. Showing a tool does not prove provider approval, live delivery or background-job readiness.
