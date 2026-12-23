# Actual local screen sweep — 4 December 2026

Normal password form login and actual local API responses; no mocked response data. Each role used a separate browser context. No Save, Send, Delete or external Connect action was clicked. This records route rendering and visible controls; it is not proof of every button, provider delivery or full WhatsOmni feature parity.

## Result

- Four normal role logins passed and were verified through the authenticated user endpoint.
- 136 distinct role/target combinations opened: Customer63, Super Admin43, Partner/White-label25 (including its hidden tier-gated payment page), Agent5.
- 136 target responses returned200; 0 client exceptions were observed. One canonical route alias was followed.
- All affected routes were re-opened after the standard throttle window recovered. No rate-limit counters or protections were reset/disabled. Final observed pages retained no429responses.
- Two missing-WhatsApp-setup warnings and one partner-tier restriction rendered as expected for the sample account. These are usable warning states, not proof of configured external services.

## Actual screen outcomes

| Portal | Screen | Target | HTTP | Outcome | Headings / state |
| --- | --- | --- | --- | --- | --- |
| Super Admin | Dashboard | `/dashboard` | 200 | rendered | Welcome back, Platform; Manage the platform |
| Super Admin | Customers | `/tenants` | 200 | rendered | Customers |
| Super Admin | Partners | `/partner-overview` | 200 | rendered | Partners Wallet Management |
| Super Admin | Partner health | `/partner-health` | 200 | rendered | Partner health |
| Super Admin | Plans & Billing | `/billing` | 200 | rendered | Plans & billing; Assign Plan |
| Super Admin | Partner tiers | `/partner-tiers` | 200 | rendered | Partner tiers; Partners |
| Super Admin | Commercial pricing | `/plan-pricing` | 200 | rendered | Commercial pricing; Direct customer plans |
| Super Admin | Product access | `/products` | 200 | rendered | Product marketplace; Create product |
| Super Admin | Payment gateways | `/payments` | 200 | rendered_with_readiness_or_permission_disclosure | Settings; Checkout tax rate |
| Super Admin | Invoices | `/invoices` | 200 | rendered | Invoices; Invoice records |
| Super Admin | Wallet transactions | `/wallets` | 200 | rendered | Wallets & transactions; Workspaces |
| Super Admin | Recharge requests | `/recharge-requests` | 200 | rendered | Recharge requests |
| Super Admin | Credit rules | `/credit-rules` | 200 | rendered | Credit Engine; New rule |
| Super Admin | WhatsApp rates | `/rates` | 200 | rendered | WhatsApp rates |
| Super Admin | Currency rates | `/currency-rates` | 200 | rendered | Currency rates |
| Super Admin | Partner commissions | `/partner-commissions` | 200 | rendered | Partner commissions; Settlement lifecycle |
| Super Admin | WhatsApp setup | `/platform-settings` | 200 | rendered_with_readiness_or_permission_disclosure | WhatsApp Business API; Platform readiness |
| Super Admin | Template library | `/template-starters` | 200 | rendered | Template starters; Admin-managed starters |
| Super Admin | Chatbot starters | `/chatbot-starters` | 200 | rendered | Shared chatbot starters; Super Admin starters |
| Super Admin | Display names | `/display-name-status` | 200 | rendered_with_readiness_or_permission_disclosure | WhatsApp display names; Request in Meta |
| Super Admin | Number migrations | `/number-migrations` | 200 | rendered | WhatsApp number migrations; Migration queue |
| Super Admin | Custom domains | `/domains` | 200 | rendered_with_readiness_or_permission_disclosure | White-label Domains; Add domain |
| Super Admin | Media storage | `/storage-config` | 200 | rendered_with_readiness_or_permission_disclosure | Media storage; WhatsApp upload storage |
| Super Admin | AI routing & defaults | `/ai-routing` | 200 | rendered | Settings; AI Control Center |
| Super Admin | AI providers | `/ai-providers` | 200 | rendered_with_readiness_or_permission_disclosure | AI providers; Key activity |
| Super Admin | AI Prompts | `/ai-prompts` | 200 | rendered | AI Prompt Management; New template |
| Super Admin | AI Categories | `/ai-template-categories` | 200 | rendered_with_readiness_or_permission_disclosure | AI Template Categories 0 records |
| Super Admin | Website & sign-in content | `/cms` | 200 | rendered | Website & legal pages; New content |
| Super Admin | Platform health | `/platform-health` | 200 | rendered_with_readiness_or_permission_disclosure | Platform Health; Server and security |
| Super Admin | Platform monitor | `/platform-monitor` | 200 | rendered | Platform Monitor |
| Super Admin | Provider incidents | `/provider-routes` | 200 | rendered | WhatsApp provider routes; Provider incident timeline |
| Super Admin | Backup & releases | `/platform-operations` | 200 | rendered | Backup, recovery & deployment; Request an operation |
| Super Admin | Customer support | `/platform-support` | 200 | rendered | Support tickets |
| Super Admin | Audit logs | `/audit-logs` | 200 | rendered | Audit Logs |
| Super Admin | Platform staff | `/platform-staff` | 200 | rendered | Platform staff |
| Super Admin | Email delivery | `/smtp-config` | 200 | rendered_with_readiness_or_permission_disclosure | Email / SMTP |
| Super Admin | Google sign-in | `/google-login-config` | 200 | rendered | Sign in with Google |
| Super Admin | Secret vault | `/secret-vault` | 200 | rendered | Secret vault; Add secret |
| Super Admin | Languages | `/languages` | 200 | rendered | Languages; Language master |
| Super Admin | White-label customers (configured workflow) | `/white-label-customers` | 200 | rendered | White-label customers |
| Super Admin | Trials (configured workflow) | `/trials` | 200 | rendered | Trials |
| Super Admin | Partner applications (configured workflow) | `/partner-applications` | 200 | rendered | Partner applications |
| Super Admin | Customer referrals (configured workflow) | `/customer-referrals` | 200 | rendered | Refer & earn payouts |
| Customer | Home | `/dashboard` | 200 | rendered | Good night, Business; Connect WhatsApp Business |
| Customer | Analytics & Reports | `/dashboard/analytics` | 200 | rendered | Analytics; WhatsApp activity |
| Customer | Inbox | `/dashboard/inbox` | 200 | rendered | Chats; Select a conversation |
| Customer | Connected channels | `/channels` | 200 | rendered_with_readiness_or_permission_disclosure | Connected channels; Inbox channels |
| Customer | Website live chat | `/webchat` | 200 | rendered | Web chat widget; Appearance |
| Customer | Quick replies | `/canned-replies` | 200 | rendered | Quick replies |
| Customer | Chats by label | `/kanban` | 200 | rendered | Chats by label; Unlabeled |
| Customer | Team tasks | `/agent-tasks` | 200 | rendered | Team tasks; New task |
| Customer | Agents & roles | `/settings/teams` | 200 | rendered | Agents & roles; People and access |
| Customer | Campaigns | `/dashboard/campaigns` | 200 | rendered | Campaigns; No campaigns yet |
| Customer | Templates | `/dashboard/templates` | 200 | rendered_with_readiness_or_permission_disclosure | WhatsApp Templates |
| Customer | Instagram & Comment to DM | `/instagram` | 200 | rendered | Comment to DM; Auto-reply rules |
| Customer | Social publishing | `/social` | 200 | rendered_with_readiness_or_permission_disclosure | Social Publishing; Accounts |
| Customer | SMS | `/sms` | 200 | rendered | SMS Gateway; Provider settings |
| Customer | Email marketing | `/email-marketing` | 200 | rendered | Email Marketing; Compose campaign |
| Customer | Ads planner | `/ads-planner` | 200 | rendered_with_readiness_or_permission_disclosure | Ads planner; Campaign goal |
| Customer | Meta Ads | `/meta-ads` | 200 | rendered_with_readiness_or_permission_disclosure | Meta Ads; Meta Ads account is not connected |
| Customer | Google Ads | `/google-ads` | 200 | rendered_with_readiness_or_permission_disclosure | Google Ads; Google Ads account is not connected |
| Customer | Ask for Reviews | `/review-requests` | 200 | rendered_with_expected_setup_warning | Ask for Reviews; Your WhatsApp sender; WhatsApp sender needs setupConnect your own WhatsApp Business account in WhatsApp settings. Meta bills that account directly. |
| Customer | Contacts | `/dashboard/contacts` | 200 | rendered | Contacts |
| Customer | Contact groups | `/contact-groups` | 200 | rendered | Contact Groups |
| Customer | Sales pipeline | `/pipelines` | 200 | rendered | Sales pipeline |
| Customer | Appointments | `/appointments` | 200 | rendered | Appointments; No appointments in this view |
| Customer | Follow-ups | `/follow-ups` | 200 | rendered | Team follow-up queue |
| Customer | Customer data | `/cdp` | 200 | rendered | Customer timeline |
| Customer | Chatbots & flows | `/chatbot` | 200 | rendered | Automation |
| Customer | AI Agents | `/dashboard/ai-agents` | 200 | rendered_with_readiness_or_permission_disclosure | Bots & playground; Inbound auto-reply |
| Customer | Knowledge bases | `/knowledge-base` | 200 | rendered | AI & Knowledge |
| Customer | AI providers | `/ai-providers` | 200 | rendered_with_readiness_or_permission_disclosure | AI providers; Key activity |
| Customer | AI Studio | `/ai-studio` | 200 | rendered | AI Creative Studio |
| Customer | AI usage & limits | `/ai-usage` | 200 | rendered | Usage & limits; Limits |
| Customer | Drip sequences | `/dashboard/workflow-builder` | 200 | rendered | Drip sequences |
| Customer | Autopilot | `/autopilot` | 200 | rendered | Campaign Autopilot |
| Customer | AI segments | `/ai-segment` | 200 | rendered | AI Smart Segmentation |
| Customer | Auto-assign rules | `/settings/automation` | 200 | rendered | Auto-assign rules |
| Customer | Welcome & away | `/settings/auto-replies` | 200 | rendered | Welcome & away messages; Welcome message |
| Customer | Auto reminders | `/auto-reminders` | 200 | rendered | Auto reminders |
| Customer | Business hours | `/settings/business-hours` | 200 | rendered | Business Hours; Holidays (closed all day) |
| Customer | WhatsApp forms | `/whatsapp-forms` | 200 | rendered | WhatsApp Forms |
| Customer | Form fields | `/settings/custom-attributes` | 200 | rendered | Form Fields; No matching fields |
| Customer | Macros | `/settings/macros` | 200 | rendered | Macros |
| Customer | Calls & numbers | `/calling` | 200 | rendered_with_readiness_or_permission_disclosure | Calls & numbers; Live Monitor |
| Customer | AI call assistants | `/call-assistants` | 200 | rendered_with_readiness_or_permission_disclosure | AI Call Assistants |
| Customer | AI receptionist | `/ai-receptionist` | 200 | rendered | AI Receptionist |
| Customer | Commerce | `/commerce` | 200 | rendered | Meta Catalog; WhatsApp catalog settings |
| Customer | Shopify hub | `/integrations/shopify` | 200 | rendered_with_readiness_or_permission_disclosure | Shopify workspace; Your store connection |
| Customer | Customer retention | `/retention` | 200 | rendered | Contact retention radar; Next best retention queue |
| Customer | Integrations | `/dashboard/integrations` | 200 | rendered | Integrations |
| Customer | Growth tools | `/chat-widgets` | 200 | rendered | Growth tools; Customise |
| Customer | Links & QR codes | `/qr-codes` | 200 | rendered | Growth tools |
| Customer | WhatsApp numbers | `/whatsapp-numbers` | 200 | rendered | WhatsApp Numbers; Connect a WhatsApp number |
| Customer | Billing | `/dashboard/billing` | 200 | rendered | Plan & Billing; Your partner’s customer plans |
| Customer | Refer & earn | `/refer` | 200 | rendered | Refer & earn |
| Customer | Developer | `/developer` | 200 | rendered | API keys; Create key |
| Customer | Webhooks | `/webhooks` | 200 | rendered | Webhooks; Delivery logs |
| Customer | Account profile | `/dashboard/settings` | 200 | rendered | Account & profile; Profile details |
| Customer | WhatsApp notifications | `/settings/whatsapp-notifications` | 200 | rendered_with_readiness_or_permission_disclosure | WhatsApp notifications; Delivery history |
| Customer | Security | `/security` | 200 | rendered_with_readiness_or_permission_disclosure | Security; Google sign-in |
| Customer | Support access | `/settings/support-access` | 200 | rendered | Customer-approved support access; Support session PIN |
| Customer | Audit logs | `/audit-logs` | 200 | rendered | Audit Logs |
| Customer | Compliance | `/compliance` | 200 | rendered | Compliance Firewall; Default mode |
| Customer | Support | `/dashboard/support` | 200 | rendered | Support; Ask Nexa Flow |
| Customer | WhatsApp setup (dashboard workflow) | `/whatsapp-settings` | 200 | rendered_with_expected_setup_warning | WhatsApp Settings; Primary WhatsApp number; WhatsApp account is not connectedConnect a WhatsApp Business account and number before sending messages.Choose how to connect |
| Partner / White-label | Dashboard | `/partner/dashboard` | 200 | rendered_with_readiness_or_permission_disclosure | Welcome back, Medscub Partner Demo; Reading portfolio signals… |
| Partner / White-label | Customers | `/partner/customers` | 200 | rendered | Customers |
| Partner / White-label | Demo-to-Paid | `/partner/demos` | 200 | rendered | Demo-to-Paid Engine; Generate a tailored demo account from a prospect brief |
| Partner / White-label | Commissions | `/partner/commissions` | 200 | rendered | Commissions; Tax & payout identity |
| Partner / White-label | Invoices | `/partner/invoices` | 200 | rendered | Invoices |
| Partner / White-label | Coupons | `/partner/coupons` | 200 | rendered | Coupons |
| Partner / White-label | Proposals | `/partner/proposals` | 200 | rendered | AI Proposal Generator; Proposal preview appears here |
| Partner / White-label | Partner plan | `/partner/plan` | 200 | rendered | Partner plan |
| Partner / White-label | Wallet & Recharge | `/partner/wallet` | 200 | rendered_with_readiness_or_permission_disclosure | Partner wallet; Available balance |
| Partner / White-label | Messaging rates | `/partner/pricing` | 200 | rendered_with_readiness_or_permission_disclosure | Customer pricing; WhatsApp message estimates |
| Partner / White-label | Customer connections | `/partner/channels` | 200 | rendered | Customer connections |
| Partner / White-label | Customer insights | `/partner/ai` | 200 | rendered | AI overview; Spend by feature |
| Partner / White-label | Teams | `/partner/team-members` | 200 | rendered | Team & access |
| Partner / White-label | Support Tickets | `/partner/tickets` | 200 | rendered | Support tickets |
| Partner / White-label | Partner Profile | `/partner/account` | 200 | rendered | Account Settings; Account Information |
| Partner / White-label | Notifications & Support | `/partner/support` | 200 | rendered | Help & Support; Learning Resources |
| Partner / White-label | API keys | `/partner/api-keys` | 200 | rendered_alias_or_redirect | Customers |
| Partner / White-label | Audit Log | `/partner/audit` | 200 | rendered | Audit Log |
| Partner / White-label | White-label Setup | `/partner/whitelabel` | 200 | rendered | White-label setup and domains |
| Partner / White-label | Branded Android app | `/partner/android-app` | 200 | rendered | Branded Android app; Buy your branded APK |
| Partner / White-label | Domain Health | `/partner/domains` | 200 | rendered | Domain health; Cloudflare infrastructure automation |
| Partner / White-label | Theme Builder | `/partner/theme` | 200 | rendered | Theme builder; Presets |
| Partner / White-label | UI/Menu Manager | `/partner/menu` | 200 | rendered | Menu manager; Core |
| Partner / White-label | Product Access | `/partner/products` | 200 | rendered | Product access |
| Partner / White-label | Payment gateways (configured tier-gated target) | `/partner/payment-gateways` | 200 | rendered_with_expected_tier_restriction | Payment gateways; Connect a merchant account; An active white-label partner tier is required for merchant payments. |
| Agent | My Queue | `/agent/home` | 200 | rendered | My Queue; Most urgent conversations |
| Agent | Inbox | `/agent/inbox` | 200 | rendered | Chats; Select a conversation |
| Agent | Tasks | `/agent/tasks` | 200 | rendered | Team tasks |
| Agent | My leads | `/agent/leads` | 200 | rendered | My leads; New |
| Agent | Schedule | `/agent/appointments` | 200 | rendered | Schedule and performance; Routing status |

## Genuine issues found during this inspection

- The Drip enrollment contact-name link targets a missing contact detail page. An existing sample-owned contact produced a real404. [Evidence](../outputs/drip-contact-link-check-2026-12-04.json).
- High-rate traversal and other open local tabs exhausted the normal API budgets. The tested frontend treated a temporary identity lookup429as no session and redirected. Root is fixing that separate UX issue; authentication and permission checks were not bypassed by this sweep.
- Sixteen later Customer targets and Agent login were initially unverified because of the throttle. They subsequently rendered under a fresh normal login after the natural window rolled over. The initial observations remain in each row's `previousAttempts`.

## Scope and caveats

- Forms, buttons and dropdowns are counted per page in JSON; those counts represent observed controls, not every popup/save/send outcome.
- Normal Customer navigation supplied62targets, SuperAdmin39, Partner24, Agent5. Added one dashboard WhatsApp-setup target, four configured Admin workflow targets and the tier-gated Partner payment page from the source inventory.
- The source inventory and parent's visible browser checks separately identified missing navigation registry entries. This sweep establishes their direct page routes render; it does not claim the old menu already displayed those links.
- Most pages request an optional system-announcement CMS document and receive404with built-in fallback content. Those optional content404s are retained in JSON, separately from page status.
- Local sample accounts have no live connected-provider acceptance. Paid Ads, payment, messages and company verification were not submitted.
- This record covers the production build inspected before parent's new navigation/auth fixes. Those specific controls need post-build retesting.

[Machine-readable results](../outputs/actual-screen-sweep-2026-12-04.json)
