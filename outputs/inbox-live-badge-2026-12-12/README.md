# Inbox Live badge color fix — reviewed, not deployed

The genuine realtime badge showed gray text and a black dot because console sidebar rules matched the hexadecimal utility classes inside the Inbox content aside. This bounded component patch uses equivalent RGB text classes, a green dot in light mode, and a brighter green dot in dark mode. The original realtimeConnected conditions, titles and Live/Polling labels are unchanged. The decorative dot is hidden from assistive technologies.

Web types pass. Changed-file lint has zero errors and four existing memoization warnings. An isolated browser rendered the actual Tailwind, global and console CSS with the source badge classes: it reproduced the original overrides and verified the fixed colors in light/dark, retaining neutral Polling states. This is CSS acceptance, not full Inbox E2E or production deployment.

Only source-only.patch is the runtime change; the full local source snapshots include pre-existing unrelated work and are not part of this patch publication. Independent review approved only this hunk.

Deployment has not run. The known server fingerprint matched, but direct SSH authentication was rejected. Do not claim that the live site changed or rerun an older release installer. Rollback for the eventual release is this exact patch reversed against its matching source. No API, session, realtime transport or provider state is changed by this styling fix.
