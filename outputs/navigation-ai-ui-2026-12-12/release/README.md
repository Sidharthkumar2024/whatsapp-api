# Web UI release resume

**Deployment not started.** Root found the authenticated VPS console, but native input stripped heredoc newlines and left an unexecuted secondary prompt. No reconciliation output was obtained and no installer, build or service restart ran. The scripts here are preparation scaffolding only, not an approved release package.

## Resume

1. Restore a clean root shell prompt in the existing VPS console. Do not type further commands into the unfinished heredoc.
2. Paste the single physical line from `reconcile-console-one-line.txt` and press Enter. It contains only a base64-encoded read-only Python collector; base64 is transport, not encryption. Its decoded source is the body of `reconcile-console-short.txt`. It prints only source hashes/metadata, receipt hash and safe web identity fields, environment hash/metadata, service identity comparisons, disk and public SSH fingerprint. It never prints env contents, credentials or signed terminal URLs.
3. Transcribe the actual compact output into `server-observation.json`. No current production values may be inferred from historical observations. Full expected maps are derived from the exact checksum-pinned Auth predecessor payload, then enforced by a fresh strict installer preflight.
4. Run `python3 prepare-release.py --candidate` from this directory after all nine runtime sources and source checks are frozen. Review the bounded patch and exact inputs, run adapted actual-function guard tests, then independently review the installer. Root must approve exactly `review-proposal.json.inputs` in `release-review.json` before generating the final installer. Do not call the candidate approved.
5. Transfer the exact final installer through the clean console using a one-line transport, verify SHA-256, run `--preflight`, then default install. Keep the exact old web image and selected-file backups for `--rollback`. Root performs deployment and live UI verification.

## Scope

Nine runtime web files: Inbox (Live badge plus filters), template category badge, three flow-editor files, AppShell, AiCommandBar, and new loading/NavPendingIcon components. The source preimages match the recorded pre-Auth production map; this remains subject to current reconciliation and full preflight. Existing Auth copy, WhatsApp signup, Approved badge, menu policy, environment/three flags, API, one worker, Caddy and APKs remain protected. The API website-chat widget change is excluded and requires a separate API release.

The candidate packager/template/guard-test files have syntax been checked only where documented; candidate generation and adapted guard test execution remain pending actual server observations. This directory contains no password/token.
