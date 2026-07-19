# Adgrowly — Design Brief for Claude Design

Paste this whole file into Claude Design. It tells Design (1) the exact visual
system to use, (2) every screen in the product, (3) which backend each screen
is wired to (so mockups show realistic data, not lorem), and (4) the build
order. **178 screens, 123 backend route groups** — everything below is real and
functional; the job is a consistent UI pass, not inventing features.

Reference mockups already in the Design project (match these exactly):
`Adgrowly Business Panel.dc.html` (green/cream) and `Adgrowly GMB Panel.dc.html`
(purple/gray). The rest of the app should look like these two.

---

## 1. Design system (use verbatim)

Two themes, one product.

### Business Panel theme (default — warm editorial)
- **Canvas** `#f4f1e9` cream · **surface/sidebar** `#fbfaf5` · **cards** `#ffffff`
- **Borders** `#e7e2d4` (main), `#ece8de` (soft)
- **Text** `#1f1d17` strong · `#6b6859` muted · `#908c7c` subtle · `#aaa593` micro-labels
- **Brand green** `#16753c` (mark, primary, active nav) · dark `#123823` · soft bg `#e9f2ec`
- **CTA button** solid dark `#1a1726` (NOT green) with white text
- **Fonts**: **Newsreader serif** for page titles + KPI values (weight 500, letter-spacing -0.015em); **Geist** sans for body; **Geist Mono** for UPPERCASE micro-labels (9–9.5px, letter-spacing 0.1em, color `#aaa593`)
- **Radius**: 14–16px cards, 9px controls, 99px pills · soft shadows

### GMB Suite theme (Local-SEO sub-workspace — cool/technical)
Used ONLY on the GMB screens. Distinct on purpose (own "GMB Suite" identity).
- **Canvas** `#f5f5f8` cool gray · **cards** white · **borders** `#ececf1`
- **Text** `#15131f` strong · `#56536a` muted · `#8d8aa3` subtle
- **Brand purple** `#6d5efc` → `#8b7bff` gradient · strong `#5a4af0` · soft `#ece8ff`
- **CTA** dark `#1a1726`
- **Fonts**: Geist bold titles (NO serif here) · Geist Mono micro-labels
- Heat-map cells: green `#22c55e` (rank ≤3), amber `#f59e0b` (≤7), red `#f04438` (worse), gray (not found)

### Shared shell (both themes)
- **Sidebar** 248px, collapsible, sections with mono uppercase labels + count badge, green (or purple in GMB) active pill.
- **Topbar**: serif page title, search, **credits pill** (wallet balance), **Buy credits** button, notifications bell, locale + currency switchers, avatar.
- **Dark mode**: WhatsApp-style dark exists for the inbox; a full app dark pass is optional.
- **Empty states, loading skeletons, and error banners** are needed for every data screen — please design them.

---

## 2. Screens by portal (with backend wiring)

Legend: **[wired]** = real backend + data today · **[themed]** = already in the
Adgrowly look · **[old-look]** = works but still on the previous emerald/slate
styling → **needs the Adgrowly reskin** (the bulk of the job).

### A. Public / Auth (own minimal styling, not the shell)
- `/` Home (marketing) **[themed]** · `/pricing` **[wired]** live plan catalog
- `/(auth)/login`, `/signup`, `/login/2fa`, `/reset-password`, `/verify-email` **[wired]**
- `/book/[tenantId]` public booking · `/store/[tenantId]` storefront · `/help/[tenantId]` help center · `/p/[shareToken]` shared report · `/features/[slug]` **[wired]**

### B. Business Panel — tenant workspace (green/cream theme)
The core product. Shell is **[themed]**; most inner pages are **[old-look]**.
- **Dashboard** `/dashboard` **[themed]** — KPIs (contacts, campaigns, open convos, AI spend), setup checklist, quick actions
- **Inbox** `/inbox` **[themed]** — WhatsApp two-pane chat + contact-details AI panel (sentiment/summarize/extract-lead/route-agent/notes). *Missing UI: follow-up composer + send-form in the composer's attachment menu.*
- **Contacts / CDP** `/contacts`, `/contact-groups`, `/cdp`, `/segments`, `/ai-segment` **[wired, old-look]**
- **Campaigns / Broadcast** `/campaigns`, `/broadcast`, `/broadcast/create` **[wired]** — 5-step broadcast wizard
- **Templates** `/templates`, `/templates/create`, `/dashboard/templates` **[wired]** — Meta template builder (all categories, live phone preview)
- **Chatbot & Flows** `/chatbot`, `/flows`, `/flows/[id]/edit` (visual builder), `/flows/[id]/analytics`, `/dashboard/workflow-builder`, `/dashboard/chatbot-builder` **[wired]**
- **AI** `/ai-agents`, `/ai-studio`, `/ai-receptionist`, `/ai-visibility`, `/ai-usage`, `/knowledge-base`, `/call-assistants` **[wired, old-look]**
- **Drip / Follow-ups** `/drip-sequences`, `/drip-sequences/[id]/edit`, `/follow-ups`, `/canned-replies` **[wired]**
- **Commerce** `/commerce`, `/commerce/orders`, `/products`, `/appointments`, `/whatsapp-forms` **[wired]**
- **Channels** `/channels`, `/whatsapp-settings`, `/instagram`, `/sms`, `/email-marketing`, `/webchat`, `/chat-widgets`, `/qr-codes`, `/number-migrations` **[wired]**
- **Pipelines / Leads** `/leads`, `/pipelines`, `/kanban`, `/nps`, `/agent-tasks` **[wired]**
- **Reports** `/reports/overview|inbox|conversations|agents|team|sla|csat|labels|bot` **[wired]** + `/dashboard/analytics` (CSV/PDF export)
- **Wallet / Billing** `/dashboard/wallet`, `/dashboard/billing`, `/billing`, `/wallet-risk` **[wired]** — ledger, low-balance, auto-recharge, **postpaid usage statement**
- **Integrations** `/dashboard/integrations`, `/integrations` **[themed]** — 12-connector hub
- **Settings** `/settings/automation|business-hours|custom-attributes|labels|macros|teams|user-features`, `/dashboard/settings` **[wired]**
- **Developer** `/developer` **[wired]** — API keys, usage logs, OpenAPI
- **Onboarding** `/onboarding` setup wizard **[wired]**

### C. GMB Suite — Local SEO (purple/gray theme) — **[themed]**, feature-complete
Matches `Adgrowly GMB Panel.dc.html`.
- `/gmb-dashboard` overview · `/gmb-ranking` (keyword tracker + **grid heat-map + local leaderboard + competitor battle map**) · `/gmb-reputation` (reviews + AI reply) · `/gmb` (posts) · `/gmb-insights` (performance) · `/gmb-citations` (NAP/directory) · `/gmb-locations` (profile) · `/gmb-reports` · `/gmb-advisor` · `/gmb-descriptions` · `/gmb-images` · `/store-locator` · `/managed-services` · `/services` **[all wired]**

### D. Partner / White-label portal (partner theme — has its own PartnerShell)
- `/partner/dashboard`, `/customers`, `/team`, `/wallet`, `/commissions`, `/proposals`, `/demos`, `/products`, `/channels`, `/domains`, `/whitelabel` (branding + live preview), `/theme`, `/ai`, `/tickets`, `/menu` **[wired]**

### E. SuperAdmin — platform panel (green/cream theme, sidebar says "Admin panel")
- **Tenants** `/tenants`, `/tenants/[id]`, `/tenants/new` **[wired]** — feature-flag grid, partner economics
- **Wallets / Billing** `/wallets`, `/credit-rules`, `/rates`, `/plan-pricing`, `/currency-rates`, `/payments`, `/recharge-requests`, `/credit-lines` **[wired]**
- **Providers** `/provider-routes` **[themed]** — BSP routing + health-based fallback (encrypted config)
- **Compliance / Health** `/compliance`, `/platform-monitor`, `/platform-health`, `/audit-logs`, `/security`, `/retention` **[wired]**
- **Config / Keys (all encrypted-at-rest, masked)** `/platform-settings` (Meta app secret), `/google-config` (GBP OAuth), `/google-login-config`, `/smtp-config`, `/storage-config` (S3/R2), `/secret-vault`, `/ai-providers`, `/ai-routing` **[wired]**
- **Content / Locale** `/cms`, `/languages`, `/domains`, `/help-center`, `/help-center/categories` **[wired]**
- **GMB admin** `/gmb-admin` + `/customers|partners|invoices|transactions|api-key` **[wired]**

### F. Agent portal (support agents — AgentShell)
- `/agent/home`, `/agent/inbox`, `/agent/leads`, `/agent-tasks` **[wired]** — auto-scoped to the assignee

---

## 3. What's genuinely NOT built yet (design AND build)
Everything above is wired. These have no UI because the feature is new:
1. **Remaining Adgrowly mockups** to author: Dashboard, WhatsApp Panel, Home, Feature Map (the other `.dc.html` files).
2. **GBP Q&A** (questions inbox + AI-drafted answers), **Place Actions** (booking links), **Verifications** (status + customer-initiated request) — mirror the reviews UI.
3. **Inbox follow-up composer + send-form** — attachment menu in the WhatsApp composer.
4. **White-label sandboxed iframe preview** — live customer-portal preview with partner branding.
5. **Postpaid cycle invoice** screen (usage statement exists; the invoice/payment-reset flow is pending a product decision).

---

## 4. Suggested design order (highest leverage first)
1. **Reskin the Business Panel inner pages** to the Adgrowly look — Dashboard is done; do Inbox polish → Contacts → Campaigns → Reports → Wallet/Billing → Settings. This is the biggest visible win (most-used screens).
2. **Component kit first**: cards, KPI tiles (serif value + mono label), tables, empty states, skeletons, toasts, modals, form controls, tabs, filter pills — so every page composes from one set.
3. **Partner portal** pass (it has its own shell/theme today).
4. **SuperAdmin** config/keys pages — consistent "masked secret + Test + Rotate" pattern across google-config / smtp-config / storage-config / secret-vault.
5. The **not-built** screens in §3.

Deliverables per screen: default, empty, loading, and error states; light theme required, dark optional (except Inbox which already has dark).
