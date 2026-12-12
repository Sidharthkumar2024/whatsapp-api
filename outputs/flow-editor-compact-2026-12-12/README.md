# Compact chatbot editor UI

The editor previously spent substantial viewport height on full-width settings rows and large controls. Loop limits, Reply channels and Schedules now open from compact header buttons in a centered, keyboard-accessible settings dialog. Panels stay mounted so unsaved input survives section switches and reopening.

The builder toolbar uses 32px controls and a horizontal scrolling row below desktop widths. Palette and inspector widths are reduced, actions use compact rows with full accessible names and tooltips, and the minimap is 144x96. Nodes, connections and graph behavior are unchanged.

## Delivery

`source-only.patch` contains only this task's three runtime file changes, relative to the exact preimages in `source-manifest.json`. `header-test-only.patch` updates existing selectors and adds two meaningful persistence/deep-link cases. The source worktree contains extensive unrelated changes; no bulk source snapshot or unrelated files are included in this publication. Apply only against matching preimages after reconciling the target release.

## Verification

Full web typecheck and scoped page/bindings/test lint passed. Full FlowEditor lint still reports six pre-existing React hooks errors; the baseline comparison is unchanged. The full Playwright suite was not run. Independent source review approved the exact UI changes.

CUA tested actual changed components in the isolated local fixture at 320, 390, 687, 1024, 1512 and 1920px: toolbar 46px throughout, no page horizontal overflow, accessible offscreen actions, retained unsaved settings, hash navigation, Escape/focus return and palette add/undo. Light and dark themes were exercised. All interactions used fictional data and recorded zero API writes. This is local UI acceptance, not production/provider verification. See `validation.json` for exact scope and limits.

## Release state

**Not deployed.** Live chatbot contents and settings were not changed. Existing VPS SSH authentication is rejected; publishing the patch does not install it on production.
