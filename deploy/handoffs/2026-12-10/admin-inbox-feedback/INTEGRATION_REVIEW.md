# Combined eight-file integration review proposal

**Root approval pending. No combined installer has been packed, pushed or executed.**

All eight current sources match the exact component-reviewed hashes. All pre-edit snapshots match the immutable production base or latest deployed patch chain. The corrected plan patch is independently approved after 14 API and 20 browser tests; Inbox verification covers 86 tests, and number feedback covers 13 browser checks with web types passed.

| Runtime file | Reviewed SHA256 |
|---|---|
| `apps/api/src/routes/whatsapp.routes.ts` | `3df57dd7f58f0df7ec542194a93368e1408c55fc07e3c6b5d836d99307bd2a8c` |
| `apps/api/src/services/whatsappWebhook.service.ts` | `ff6db17265c95420d758403fbfa48ab54b0d88b404d2d57a44ccc02c6efa7988` |
| `apps/api/src/services/optIn.service.ts` | `5702b3d0eb8e55cddc026f633cbfb7f6b85ee4471231accbb3742433fc42b21d` |
| `apps/api/src/routes/admin.routes.ts` | `3bfd4834a62cc6b27900e30fa9675a5581bd250715204fabce980a37d2f226b0` |
| `apps/web/app/billing/page.tsx` | `14cb45e1d5859fcf4f2d9b7182a68386e82fc0bc4d9bbfd1235cc26e1a8c1b65` |
| `apps/web/app/tenants/[id]/page.tsx` | `97331ba623f9184acda160d7652fe4f3508069a092b2d821e4a86b76dd91c3d5` |
| `apps/web/app/whatsapp-numbers/[id]/page.tsx` | `9749a9c2ffa7455e963d1f4b4dd1cbb8208603653eae8bd7e3e247cc03aacc1e` |
| `apps/web/app/whatsapp-settings/page.tsx` | `ff06a1457acddb2260ed00760ffb176f9539a4e8f9bc291fada5ea2d5233b79a` |

The approval proposal records exact before hashes and binds the installer, builder and guard-check code hashes. It is deliberately proposed/pending. The builder requires a separate explicit root approval artifact and exact packaging-code hash matches.

Sixteen mocked rollback/drift cases and six web provenance checks pass. The template keeps worker/environment/local image tags unchanged, verifies source ownership/mode and guarded context, and restores API plus web sources, manifest and images together. Concurrent drift refuses restoration.

Unchanged dependency count: 312. Unselected local dependency drift: none.

The separate authentication-timeout fix is excluded. If that work changes a guarded local dependency before packing, the builder will stop; do not discard that work or bypass the guard. Actual missing Hi root cause, real provider delivery, and live plan activation remain separate production checks.
