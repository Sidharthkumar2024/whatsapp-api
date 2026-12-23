# WhatsMax Super Admin reference — 4 December 2026

## Observed access and scope

The user supplied a public demo account. The provided
[Admin login](https://whatsmax-demo.spagreen.net/admin/login) redirects to the
[shared sign-in page](https://whatsmax-demo.spagreen.net/login). Its visible
Administrator demo action authenticated the isolated reference session and
opened [the Admin dashboard](https://whatsmax-demo.spagreen.net/admin), which
identifies the signed-in role as Super Admin. The user's Safari, Nexa Flow
sessions, forms and local data were not involved.

All **26 visible Admin menu destinations rendered a page title and heading**.
Twelve empty editors, six non-default tabs and the global search dialog were
opened safely. No field was edited and no form was submitted. Existing rows,
passwords, cookies, tokens and stored integration values are omitted from the
retained evidence. The isolated browser session was closed after the pass.

The demo explicitly states that changes are disabled. It also warns that email
transport is set to log, so email will not be delivered. These observations
limit acceptance: rendered enabled-looking save/configure controls are not
evidence of successful writes, provider delivery or a working production setup.

## Authenticated menu inventory

All paths below are relative to `https://whatsmax-demo.spagreen.net`.

| Section | Page | Path | Read-only controls and UI observed |
| --- | --- | --- | --- |
| Overview | Dashboard | `/admin` | Date ranges, trend charts with data tables, subscription/client/message totals, recent rows and AI-cost ranking. |
| Clients & Billing | Client Management | `/admin/clients` | Search/list pagination, CSV export link, Add Client editor. No customer detail or impersonation action invoked. |
| Clients & Billing | Plans | `/admin/plans` | Monthly/yearly/trial/flag listing, New plan, workspaces-without-subscription affordance. |
| Clients & Billing | Subscriptions | `/admin/subscriptions` | User/plan/status/gateway/renewal list, export affordance, New subscription. |
| Clients & Billing | Payments | `/admin/payments` | User/gateway/amount/status/date/invoice list and pagination. No invoice/refund action invoked. |
| Clients & Billing | Payment Gateways | `/admin/payment-gateways` | Gateway cards with Configure, Enabled and Test mode. No provider editor/test/toggle invoked. |
| Clients & Billing | Coupons | `/admin/coupons` | Discount/duration/redemptions/expiry/enabled list; New coupon. |
| Clients & Billing | Tax Rates | `/admin/tax-rates` | Country/region/rate/inclusive/enabled list; New tax rate. |
| Clients & Billing | Wallets | `/admin/wallets` | Workspace/client/balance/state/activity list and Search. No balance adjustment. |
| Clients & Billing | Wallet top-ups | `/admin/wallet-topups` | Status and Method filters; explicit no-bank-transfers-waiting state. |
| Clients & Billing | Usage pricing | `/admin/usage-pricing` | Rate card, Markup & charging, Wallet settings, Top-up packs; no-rates and no-packs states. CSV/import/starter-table/rate actions were inventoried only. |
| Content | Site Content | `/admin/landing-page` | Section editors for visibility, Navbar, SEO, Hero, metrics, trusted brands, channels, problem/solution, features, how-it-works, integrations, why-us, security, testimonials, FAQ, CTA and About. No publication. |
| Content | CMS Pages | `/admin/cms-pages` | Title/slug/layout/status/updated listing; New page. |
| Content | Email | `/admin/email-system` | SMTP and Email templates tabs; explicit no-SMTP state and disabled test-email control. Empty SMTP editor opened without saving. |
| Content | Support | `/admin/support` | Subject/requester/status/replies/created list, New ticket link. No ticket/reply sent. |
| Configuration | Languages | `/admin/locales` | Locale/RTL/missing/order/enabled list; language/namespace/search/missing-only translation controls, scan/import/export/auto-translate affordances. No scan/import/AI job invoked. |
| Configuration | Currencies | `/admin/currencies` | Code/symbol/decimals/exchange-rate/enabled list; Add currency. |
| Configuration | Integrations | `/admin/integrations` | Meta, Social OAuth, e-commerce OAuth, AI/LLM, maps, Google Workspace, vector store and storage groups. Credential/test-state columns; no reveal/test/toggle. |
| Configuration | Ai | `/admin/ai` | AI Dashboard with chatbot/workspace/run/token reporting. |
| Configuration | Settings | `/admin/settings` | General branding, Firebase and Advanced tabs. No upload, key generation or save. |
| Configuration | Pusher Settings | `/admin/pusher` | Realtime-enabled, App ID, key, secret and cluster field labels; Test connection and Save were not invoked. |
| System | Roles & Permissions | `/admin/roles` | Permission catalog and New permission/New role affordances. New role editor inspected without assignment changes. |
| System | Admins | `/admin/admins` | Admin list/search; New admin editor. No invite or account created. |
| System | Audit log | `/admin/audit-log` | User/action/auditable/IP/date columns and pagination. Row details omitted. |
| System | Cron Setup | `/admin/cron` | Cron setup screen and Refresh affordance; no scheduling change. |
| System | Queue | `/admin/queue` | Queue monitor status/count panels and Refresh; no retry/delete/worker action. |

## Empty editors actually opened

Each editor was abandoned without entering a value or submitting. Most were
closed by subsequent page navigation; Tax rate was explicitly cancelled, and
the final SMTP editor was explicitly cancelled before the search check.

| Editor | Fields/sections visible |
| --- | --- |
| Add Client | Name, email, phone, address, status, base currency, currency symbol/position. Create initially disabled. |
| New plan | Identity, description, currency, monthly/yearly prices, trial days, Stripe price references, capacity limits, feature lines, enabled/featured/popular/white-label flags. |
| Create subscription | Search user, plan, billing cycle and status. |
| New coupon | Code, percentage/discount type, duration, max redemptions, expiry, applicable plans, enabled. |
| New tax rate | Name, country, region, percentage, inclusive/exclusive and enabled; Cancel/Create tax rate/Close actions. |
| New role | Name, key, description and granular permission selection. |
| New admin | Name, email, password/confirmation, status and role selection. No credentials entered. |
| New CMS page | Title, slug, HTML content, meta title/description, layout and published flag. |
| Add language | Code, flag emoji, display/native names, sort order, enabled and RTL. |
| Add currency | Code, symbol, decimals, exchange rate, enabled and default flag. |
| Custom provider | Slug, label, mode, enabled and optional masked value. No Show value or provider test. |
| Add SMTP configuration | Host, port, username/password, encryption, sender identity and use-configuration flag. |

The plan editor exposes **21 capacity fields**: users, storage, contacts,
WhatsApp accounts, QR numbers, templates, WhatsApp messages, campaigns, SMS,
emails, Inbox agents, AI tokens, knowledge bases, chatbots, social accounts,
social posts, lead credits, automations, number checks, call minutes and AI
call minutes. Unlimited placeholders and a Features text area are present.
This is an administrator-authored plan form. It does **not** establish a
customer feature-selector that calculates a versioned checkout quote.

## Additional tabs actually activated

Selection was verified through the selected-tab state and changed fields;
initial automation clicks that did not change the tab are not counted.

- **Usage pricing → Markup & charging:** channel labels for WhatsApp, SMS,
  Email and AI, plus plan charging-mode/markup-override columns.
- **Usage pricing → Wallet settings:** currency, low-balance threshold,
  agent grace allowance, suspend-at-zero, top-up minimum/maximum and custom
  amounts, bank transfer configuration, undelivered-message refund timing and
  purchased-credit expiry.
- **Usage pricing → Top-up packs:** separate empty state and Add pack action.
- **Settings → Firebase:** Google-login enable affordance, API key/auth
  domain/project/app labels and service-account upload. Nothing was enabled.
- **Settings → Advanced:** key-generation, add-setting and save affordances;
  stored values were not collected.
- **Email → Email templates:** name/slug/subject/status table and New template.

Global Search opened with a search-clients/users/plans input. No query or
customer result was retained.

## Candidates for Nexa Flow comparison

These are **reference observations requiring source/workflow comparison**, not
confirmed Nexa Flow gaps and not an instruction to adopt competitor prices or
architecture:

1. A single Admin plan editor makes channel/capacity allowances discoverable.
   Compare coverage and labels with Nexa Flow's existing plan-policy controls;
   keep feature-selected customer quotes as their own unfinished requirement.
2. Inspect whether country/region/inclusive-tax configuration, coupon expiry
   and redemption rules, and their customer checkout effects have equivalent
   tested workflows. A visible form alone does not validate tax correctness.
3. The landing content, CMS pages, metadata and publication state are separated.
   Compare this discoverability with Nexa Flow's existing CMS/editor coverage.
4. Locale missing-key, namespace and RTL views provide operational visibility.
   Compare with Nexa Flow's own language jobs, permission and retry controls.
5. Granular view/manage permission descriptions and worker/mail-health warnings
   are useful reference patterns. Staff-denial enforcement was not tested on
   WhatsMax because only the supplied Super Admin account was used.
6. Wallet charging, top-up packs, expiry and message refund settings are
   reference-only: Nexa Flow's verified primary WhatsApp connection remains
   customer-paid directly to Meta. No platform credit line, wallet charge,
   markup, rate or price should be inferred or enabled from this demo.

## Evidence and limitations

[Sanitized menu/editor/tab inventory](../outputs/whatsmax-admin-reference-2026-12-04/inventory.json)
contains labels, routes and control states only. No product source changed.
This pass did not test actual create/save/delete, imports/exports, grants,
secrets, impersonation, email, payment, queue/cron effects, provider receipt,
role-denial, all row menus, every popup, keyboard, mobile layout or animation.
No HTTP-status or zero-console-error claim is made from title/heading reads.
The Client portal and official documentation have separate reviewers.
