# Sidebar navigation scroll — 4 December 2026

The reported Growth tools jump reproduces on the compiled local build
`wbZZEBRvNu4zj07jLtuxl`. Moving from Click-to-chat link & QR through the
desktop Growth tools sidebar entry resets its scroll offset from 1689 to zero.
This is a fixture-based browser reproduction, not a live account mutation.

Each route mounts its own DashboardShell/AppShell after authentication. The
sidebar has its own overflow viewport and previously did not restore that
viewport when the new shell mounted. Existing links use Next client navigation.

The source fix stores the sidebar viewport in browser memory, keyed by workspace,
user, role and expanded/collapsed view, and restores it before paint. It retains
at most twenty positions,
stores no chat/account data and does not persist across a browser reload. Current
permission-filtered navigation remains authoritative. Main-page loading,
authentication and normal browser history remain unchanged.

The Growth tools regression checks both the sidebar entry and in-page QR tab,
and verifies the document survives navigation. Existing mobile QR selection,
copy/download and edit coverage stays in the same focused suite.

**Current acceptance:** source lint and the compiled regression passed on
`yI7oayEdzEW96dpanA0L7`, including navigation through both sidebar and page tabs
without a document reload. This slice is included in the 67-case focused local
UI batch recorded in `CURRENT_LOCAL_VERIFICATION_2026-12-04.md`. Historical
motion and 658-case reports are separate evidence.
