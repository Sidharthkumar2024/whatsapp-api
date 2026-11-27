# Shared UI color meanings

Color supports a label or icon; it never replaces the action's name or result.

| Meaning | Shared class | Use |
| --- | --- | --- |
| Destructive / error | `nx-button-danger`, `nx-action-danger`, `nx-status-danger` | Log out, delete, irreversible cancellation, failed requests |
| Success | `nx-action-positive`, `nx-status-success` | Confirmed success or available state |
| Warning | `nx-action-warning`, `nx-status-warning` | A condition requiring attention, including unknown presence |
| Information | `nx-action-info`, `nx-status-info` | Informational state or help |
| Neutral | `nx-action-neutral`, `nx-status-neutral` | Close, dismiss, return, or cancel a confirmation without applying it |

The `--nx-*-text`, `--nx-*-surface` and `--nx-*-border` tokens have separate
light and dark palettes. Optional `data-semantic-surface="inverse"` is reserved
for a genuinely dark surface; the console sidebar follows its selected theme.
Partner brand colors do not replace these state meanings.

`ModernButton` supports `danger` / `destructive`; `ModernBadge` and
`ModernAlert` use the same tokens. Error alerts include an error X and an
accessible error prefix. Their ordinary dismiss X remains neutral. Alerts
announce errors with `role="alert"` and other results with `role="status"`.
Icon-only controls need a meaningful accessible name; decorative icons are
hidden from screen readers. Destructive actions retain their existing
confirmation and permission behavior.

Keyboard focus uses a visible contrasting ring with an offset. A button's
label, icon and border remain readable in light and dark themes. Browser
checks cover actual shell logout controls, provider error/dismiss and the
delete confirmation's destructive action versus neutral Cancel.

Native workspace selects keep a single, non-repeating 16px arrow, inline-end
padding, readable option colors and their platform keyboard behavior. Theme
rules use `background-color` rather than resetting the arrow's background image.
Secondary actions preserve readable hover/focus feedback; empty or busy keyword
tests remain disabled with a neutral cursor.
