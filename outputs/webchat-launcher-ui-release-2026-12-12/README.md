# Website chat launcher: deployed and verified

Root completed the API-only launcher update and checked the real production `/webchat` preview. The launcher is 56px with a centered 24px SVG, zero border and a softer shadow. Configured purple is preserved; the native title attribute is absent. Opening shows the correct greeting with disabled preview input/send, and Escape closes the panel and returns focus. The editor title was restored to “Chat with us”; Preview ready and the new SVG remained visible. No message was sent.

## Exact release

- API installer SHA: `80dfe495ddbaa049ccad6ea7e4af419a064bef6e307eaa909e98cc89f914d6a2` (439,549 bytes).
- Payload SHA: `75e8a2b943372eca9b84025758139da95293aed6168cde0b2a47a9944e3fe376`.
- Source preimage: `64143b824fa2367124f1cd43a1b2a732e8bfc28df1922d634efa06ccc7b482c4`.
- Reviewed source postimage: `5aa0d0f91d94abbb5625157c3b53203db340fbaf5aca64d34f3089ee1e403471`.
- Deployed API image: `sha256:fde251ad28dc83ab40d9c7e4df33e3adc6c2882ade28f0bd6af04743b2a3857c`.
- Source manifest after: `558f5a9b8e1648f4d66d2dc321ac318e11127f10ba3554de47b2e914c17a5ade`.

The actual installer reported `deployed`, passed compiled widget and running internal HTTP checks, and preserved the newly deployed web UI, worker, Caddy, environment and all published APKs. It updated only the reviewed widget service in API; no schema or environment changes were part of this release. The signed VPS terminal expired after the actual deployed result and browser acceptance were read. The optional final raw-receipt fingerprint was not collected. `deployment-result.json` therefore contains an explicitly sanitized root observation, with raw hash/size/metadata set to null; it is not a byte-identical private receipt. No unobserved API identity fields are invented.

Local preparation passed 24 installer guard cases, 21 compiled-generator mutation cases, two complete harness integration cases and 23 independent transport cases. Root approved the exact 17 release inputs. Production and browser observations were performed by root, while this preparer made only local release/evidence files.

The reviewed source patch was already published on private branch `codex/webchat-launcher-ui-20261212` at commit `a8608c2fe0f45cb0717b5eb62b5ab87758295d9f`. This follow-up publishes bounded deployment evidence on that same branch. It excludes the dirty runtime checkout and unrelated files. Public widget responses can remain cached for 300 seconds. Meta approval and real message delivery are separate provider outcomes.
