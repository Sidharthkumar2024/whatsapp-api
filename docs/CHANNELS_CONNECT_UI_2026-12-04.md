# Channels Connect UI verification — 4 December 2026

## Final combined acceptance

The final shared build `LhqpiDMiqxak8f6BmNrMl` passed all 119 related cases,
including this module, with no failures/skips/flakes. Earlier actual captures
below retain their recorded build and sample limitations. See
[the final screenshot report](SCREENSHOT_UI_ALIGNMENT_2026-12-04.md).


The supplied WhatsOmni reference has a connection table above a grid of available gateways. Nexa Flow now uses that hierarchy while keeping its existing components, permissions and channel contracts.

The saved-connection table has Channel, Connection details, Status and Actions columns. It displays existing public account identifiers and saved/attention states, with a Manage link to each channel's existing setup workflow. Saved settings do not claim provider approval or successful delivery. This page introduces no disconnect action, connection toggle, provider request, API or schema change.

Available gateways retain WhatsApp, Instagram DMs, Facebook Messenger, explicitly enabled Telegram and Website live chat according to the existing flags and permissions. Publishing, voice, SMS and email link to their own existing tools. Shopify and WooCommerce remain separate store integrations. Website installation remains unchecked on this page. Telegram remains off unless explicitly offered to the workspace.

## Verification

- Shared build: `RjvgngieNFy_Vv_MQC1u_`.
- Scoped ESLint and `git diff --check` passed for the Channels source and new test file.
- The root's single related browser run passed all **17 Channels cases**: nine new layout/readiness cases and eight existing cases. They cover saved public fields, independent failed reads and refresh, empty and restricted states, disabled channels, explicit Telegram availability, stale-account responses, mobile keyboard table scrolling, desktop grid widths, both themes, copy failure and no automatic writes.
- The complete root run had 105 passing and 14 failing cases in other modules. This Channels receipt does not declare that entire run accepted.
- A bounded normal Customer login against the actual local API checked 390 px and 1440 px in resolved light and dark themes. All four layouts had no document overflow, client errors or API writes other than authentication. The table accepted keyboard focus and horizontal scrolling on mobile. Desktop showed three gateway columns; the controlled fixture also checked four columns at 1920 px.

The actual demo workspace has no saved WhatsApp, Instagram or Facebook connection rows. It correctly displays the verified empty state, setup guidance and unconfigured Meta sign-in; Website installation is unchecked and Telegram is off. Saved-row states, restricted access and provider errors are covered by controlled browser fixtures. No live provider connection, webhook installation, send, disconnect or delivery was tested.

## Evidence

- [Actual normal-login receipt](../outputs/reference-layout-2026-12-04/actual-channels.json)
- [Channels subset from the root browser report](../outputs/reference-layout-2026-12-04/channels-fixture-verification.json)
- [Desktop dark screenshot](../outputs/reference-layout-2026-12-04/channels-1440-dark.png)
- [Desktop light screenshot](../outputs/reference-layout-2026-12-04/channels-1440-light.png)
- [Mobile dark screenshot](../outputs/reference-layout-2026-12-04/channels-390-dark.png)
- [Mobile light screenshot](../outputs/reference-layout-2026-12-04/channels-390-light.png)

Screenshots show the default table position after the receipt's keyboard-scroll check. The screenshots and actual checks above apply to the named local build, not a production deployment.
