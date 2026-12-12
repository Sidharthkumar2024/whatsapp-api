# Template category contrast — reviewed source fix

Changes only three category style strings in the shared TemplateCategoryBadge component. Equivalent RGB text utilities avoid the generic sidebar text-[#...] gray override. All three known categories now have explicit portal-dark text colors while preserving background tokens, names, size, weight and unknown-category fallback. The shared component serves the saved list, read-only details and starter library.

Web types, changed-file lint and independent source review pass. The actual React component was rendered with the actual Tailwind/global/console styles in an isolated browser. Category contrast: light6.65–7.78:1, dark8.30–12.42:1. Unknown fallback also passes. Raw TSX class strings are included in the Tailwind scan; scanning only HTML-escaped ampersands would incorrectly omit arbitrary-selector utilities. The full template E2E suite was not run.

Source only: not deployed. No Meta template status, category data, sending or approval behavior changed. Existing server authentication limitation remains. Rollback is the same three style lines reversed against the verified preimage.
