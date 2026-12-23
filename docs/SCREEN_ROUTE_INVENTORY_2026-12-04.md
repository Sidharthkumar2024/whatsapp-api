# Portal screen and control inventory — 4 December 2026

This inventory was extracted from the current source navigation, not from earlier completion claims. It is a route plan for the live localhost pass. No page is marked opened or passed by this document. The parent acceptance report must supply current browser observations. [Machine-readable inventory](../outputs/screen-route-inventory-2026-12-04.json).

## Counts and access

| Portal | Materialized menu maximum | Conditions |
| --- | ---: | --- |
| Customer Business Admin | 63 | Current role, channel, feature and product grants intersect. |
| Customer Team Lead | 47 | Owner-only setup, billing, integration, commerce and voice controls excluded. |
| Super Admin Owner/Auditor | 43 | Owner/Auditor navigation; API write rights remain separate. Operations/Finance/Support have narrower shortcut sets. |
| Partner / White label Owner | 25 | White-label tier availability, reseller/referral labels and saved menu overrides apply. |
| Partner Admin | 9 | Dashboard, Customers, Demo-to-Paid, Proposals, Product Access, Tickets, Connections, Insights, Profile. |
| Partner Staff | 2 | Tickets and Profile only. |
| Agent | 5 | Dedicated AgentShell, with server-authorized assigned resources. |

Business/Platform menus are the intersection of the curated group definitions and the eligible base registry. See [apps/web/src/components/AppShell.tsx:1132](../apps/web/src/components/AppShell.tsx#L1132). Partner filtering is at [apps/web/src/components/PartnerShell.tsx:416](../apps/web/src/components/PartnerShell.tsx#L416), path authorization at [apps/web/src/components/PartnerShell.tsx:102](../apps/web/src/components/PartnerShell.tsx#L102). Agent navigation is at [apps/web/src/components/AgentShell.tsx:28](../apps/web/src/components/AgentShell.tsx#L28). These maxima must not be presented as the actual menu of a particular sample account.

## Customer Business Admin

| Group | Screen | Route | Source line |
| --- | --- | --- | --- |
| Overview | Home | `/dashboard` | [apps/web/src/components/AppShell.tsx:136](../apps/web/src/components/AppShell.tsx#L136) |
| Overview | Analytics & Reports | `/dashboard/analytics` | [apps/web/src/components/AppShell.tsx:137](../apps/web/src/components/AppShell.tsx#L137) |
| Conversations | Inbox | `/dashboard/inbox` | [apps/web/src/components/AppShell.tsx:143](../apps/web/src/components/AppShell.tsx#L143) |
| Conversations | Connected channels | `/channels` | [apps/web/src/components/AppShell.tsx:144](../apps/web/src/components/AppShell.tsx#L144) |
| Conversations | Website live chat | `/webchat` | [apps/web/src/components/AppShell.tsx:145](../apps/web/src/components/AppShell.tsx#L145) |
| Conversations | Quick replies | `/canned-replies` | [apps/web/src/components/AppShell.tsx:146](../apps/web/src/components/AppShell.tsx#L146) |
| Conversations | Chats by label | `/kanban` | [apps/web/src/components/AppShell.tsx:147](../apps/web/src/components/AppShell.tsx#L147) |
| Conversations | Team tasks | `/agent-tasks` | [apps/web/src/components/AppShell.tsx:148](../apps/web/src/components/AppShell.tsx#L148) |
| Conversations | Agents & roles | `/settings/teams` | [apps/web/src/components/AppShell.tsx:149](../apps/web/src/components/AppShell.tsx#L149) |
| Marketing | Campaigns | `/dashboard/campaigns` | [apps/web/src/components/AppShell.tsx:155](../apps/web/src/components/AppShell.tsx#L155) |
| Marketing | Templates | `/dashboard/templates` | [apps/web/src/components/AppShell.tsx:156](../apps/web/src/components/AppShell.tsx#L156) |
| Marketing | Instagram & Comment to DM | `/instagram` | [apps/web/src/components/AppShell.tsx:157](../apps/web/src/components/AppShell.tsx#L157) |
| Marketing | Social publishing | `/social` | [apps/web/src/components/AppShell.tsx:158](../apps/web/src/components/AppShell.tsx#L158) |
| Marketing | SMS | `/sms` | [apps/web/src/components/AppShell.tsx:159](../apps/web/src/components/AppShell.tsx#L159) |
| Marketing | Email marketing | `/email-marketing` | [apps/web/src/components/AppShell.tsx:160](../apps/web/src/components/AppShell.tsx#L160) |
| Marketing | Ads planner | `/ads-planner` | [apps/web/src/components/AppShell.tsx:161](../apps/web/src/components/AppShell.tsx#L161) |
| Marketing | Meta Ads | `/meta-ads` | [apps/web/src/components/AppShell.tsx:162](../apps/web/src/components/AppShell.tsx#L162) |
| Marketing | Google Ads | `/google-ads` | [apps/web/src/components/AppShell.tsx:163](../apps/web/src/components/AppShell.tsx#L163) |
| Marketing | Ask for Reviews | `/review-requests` | [apps/web/src/components/AppShell.tsx:164](../apps/web/src/components/AppShell.tsx#L164) |
| Audience & CRM | Contacts | `/dashboard/contacts` | [apps/web/src/components/AppShell.tsx:170](../apps/web/src/components/AppShell.tsx#L170) |
| Audience & CRM | Contact groups | `/contact-groups` | [apps/web/src/components/AppShell.tsx:171](../apps/web/src/components/AppShell.tsx#L171) |
| Audience & CRM | Sales pipeline | `/pipelines` | [apps/web/src/components/AppShell.tsx:172](../apps/web/src/components/AppShell.tsx#L172) |
| Audience & CRM | Appointments | `/appointments` | [apps/web/src/components/AppShell.tsx:173](../apps/web/src/components/AppShell.tsx#L173) |
| Audience & CRM | Follow-ups | `/follow-ups` | [apps/web/src/components/AppShell.tsx:174](../apps/web/src/components/AppShell.tsx#L174) |
| Audience & CRM | Customer data | `/cdp` | [apps/web/src/components/AppShell.tsx:175](../apps/web/src/components/AppShell.tsx#L175) |
| AI & Automation | Chatbots & flows | `/chatbot` | [apps/web/src/components/AppShell.tsx:181](../apps/web/src/components/AppShell.tsx#L181) |
| AI & Automation | AI agents | `/dashboard/ai-agents` | [apps/web/src/components/AppShell.tsx:182](../apps/web/src/components/AppShell.tsx#L182) |
| AI & Automation | Knowledge bases | `/knowledge-base` | [apps/web/src/components/AppShell.tsx:183](../apps/web/src/components/AppShell.tsx#L183) |
| AI & Automation | AI providers | `/ai-providers` | [apps/web/src/components/AppShell.tsx:184](../apps/web/src/components/AppShell.tsx#L184) |
| AI & Automation | AI Studio | `/ai-studio` | [apps/web/src/components/AppShell.tsx:185](../apps/web/src/components/AppShell.tsx#L185) |
| AI & Automation | AI usage & limits | `/ai-usage` | [apps/web/src/components/AppShell.tsx:186](../apps/web/src/components/AppShell.tsx#L186) |
| AI & Automation | Drip sequences | `/dashboard/workflow-builder` | [apps/web/src/components/AppShell.tsx:187](../apps/web/src/components/AppShell.tsx#L187) |
| AI & Automation | Autopilot | `/autopilot` | [apps/web/src/components/AppShell.tsx:188](../apps/web/src/components/AppShell.tsx#L188) |
| AI & Automation | AI segments | `/ai-segment` | [apps/web/src/components/AppShell.tsx:189](../apps/web/src/components/AppShell.tsx#L189) |
| AI & Automation | Auto-assign rules | `/settings/automation` | [apps/web/src/components/AppShell.tsx:190](../apps/web/src/components/AppShell.tsx#L190) |
| AI & Automation | Welcome & away | `/settings/auto-replies` | [apps/web/src/components/AppShell.tsx:191](../apps/web/src/components/AppShell.tsx#L191) |
| AI & Automation | Auto reminders | `/auto-reminders` | [apps/web/src/components/AppShell.tsx:192](../apps/web/src/components/AppShell.tsx#L192) |
| AI & Automation | Business hours | `/settings/business-hours` | [apps/web/src/components/AppShell.tsx:193](../apps/web/src/components/AppShell.tsx#L193) |
| AI & Automation | WhatsApp forms | `/whatsapp-forms` | [apps/web/src/components/AppShell.tsx:194](../apps/web/src/components/AppShell.tsx#L194) |
| AI & Automation | Form fields | `/settings/custom-attributes` | [apps/web/src/components/AppShell.tsx:195](../apps/web/src/components/AppShell.tsx#L195) |
| AI & Automation | Macros | `/settings/macros` | [apps/web/src/components/AppShell.tsx:196](../apps/web/src/components/AppShell.tsx#L196) |
| Voice | Calls & numbers | `/calling` | [apps/web/src/components/AppShell.tsx:202](../apps/web/src/components/AppShell.tsx#L202) |
| Voice | AI call assistants | `/call-assistants` | [apps/web/src/components/AppShell.tsx:203](../apps/web/src/components/AppShell.tsx#L203) |
| Voice | AI receptionist | `/ai-receptionist` | [apps/web/src/components/AppShell.tsx:204](../apps/web/src/components/AppShell.tsx#L204) |
| Commerce & Growth | Commerce | `/commerce` | [apps/web/src/components/AppShell.tsx:210](../apps/web/src/components/AppShell.tsx#L210) |
| Commerce & Growth | Shopify hub | `/integrations/shopify` | [apps/web/src/components/AppShell.tsx:211](../apps/web/src/components/AppShell.tsx#L211) |
| Commerce & Growth | Customer retention | `/retention` | [apps/web/src/components/AppShell.tsx:212](../apps/web/src/components/AppShell.tsx#L212) |
| Commerce & Growth | Integrations | `/dashboard/integrations` | [apps/web/src/components/AppShell.tsx:213](../apps/web/src/components/AppShell.tsx#L213) |
| Commerce & Growth | Growth tools | `/chat-widgets` | [apps/web/src/components/AppShell.tsx:214](../apps/web/src/components/AppShell.tsx#L214) |
| Commerce & Growth | Links & QR codes | `/qr-codes` | [apps/web/src/components/AppShell.tsx:215](../apps/web/src/components/AppShell.tsx#L215) |
| Account | WhatsApp numbers | `/whatsapp-numbers` | [apps/web/src/components/AppShell.tsx:221](../apps/web/src/components/AppShell.tsx#L221) |
| Account | WhatsApp setup | `/whatsapp-settings` | [apps/web/src/components/AppShell.tsx:222](../apps/web/src/components/AppShell.tsx#L222) |
| Account | Billing | `/dashboard/billing` | [apps/web/src/components/AppShell.tsx:223](../apps/web/src/components/AppShell.tsx#L223) |
| Account | Refer & earn | `/refer` | [apps/web/src/components/AppShell.tsx:224](../apps/web/src/components/AppShell.tsx#L224) |
| Account | Developer | `/developer` | [apps/web/src/components/AppShell.tsx:225](../apps/web/src/components/AppShell.tsx#L225) |
| Account | Webhooks | `/webhooks` | [apps/web/src/components/AppShell.tsx:226](../apps/web/src/components/AppShell.tsx#L226) |
| Account | Account profile | `/dashboard/settings` | [apps/web/src/components/AppShell.tsx:227](../apps/web/src/components/AppShell.tsx#L227) |
| Account | WhatsApp notifications | `/settings/whatsapp-notifications` | [apps/web/src/components/AppShell.tsx:228](../apps/web/src/components/AppShell.tsx#L228) |
| Account | Security | `/security` | [apps/web/src/components/AppShell.tsx:229](../apps/web/src/components/AppShell.tsx#L229) |
| Account | Support access | `/settings/support-access` | [apps/web/src/components/AppShell.tsx:230](../apps/web/src/components/AppShell.tsx#L230) |
| Account | Audit logs | `/audit-logs` | [apps/web/src/components/AppShell.tsx:231](../apps/web/src/components/AppShell.tsx#L231) |
| Account | Compliance | `/compliance` | [apps/web/src/components/AppShell.tsx:232](../apps/web/src/components/AppShell.tsx#L232) |
| Account | Support | `/dashboard/support` | [apps/web/src/components/AppShell.tsx:233](../apps/web/src/components/AppShell.tsx#L233) |

## Super Admin Owner

| Group | Screen | Route | Source line |
| --- | --- | --- | --- |
| Overview | Dashboard | `/dashboard` | [apps/web/src/components/AppShell.tsx:242](../apps/web/src/components/AppShell.tsx#L242) |
| Overview | Customers | `/tenants` | [apps/web/src/components/AppShell.tsx:243](../apps/web/src/components/AppShell.tsx#L243) |
| Overview | White-label customers | `/white-label-customers` | [apps/web/src/components/AppShell.tsx:244](../apps/web/src/components/AppShell.tsx#L244) |
| Overview | Partners | `/partner-overview` | [apps/web/src/components/AppShell.tsx:245](../apps/web/src/components/AppShell.tsx#L245) |
| Overview | Partner health | `/partner-health` | [apps/web/src/components/AppShell.tsx:246](../apps/web/src/components/AppShell.tsx#L246) |
| Overview | Trials | `/trials` | [apps/web/src/components/AppShell.tsx:247](../apps/web/src/components/AppShell.tsx#L247) |
| Overview | Partner applications | `/partner-applications` | [apps/web/src/components/AppShell.tsx:248](../apps/web/src/components/AppShell.tsx#L248) |
| Plans & Commerce | Plans & billing | `/billing` | [apps/web/src/components/AppShell.tsx:254](../apps/web/src/components/AppShell.tsx#L254) |
| Plans & Commerce | Partner tiers | `/partner-tiers` | [apps/web/src/components/AppShell.tsx:255](../apps/web/src/components/AppShell.tsx#L255) |
| Plans & Commerce | Commercial pricing | `/plan-pricing` | [apps/web/src/components/AppShell.tsx:256](../apps/web/src/components/AppShell.tsx#L256) |
| Plans & Commerce | Product access | `/products` | [apps/web/src/components/AppShell.tsx:257](../apps/web/src/components/AppShell.tsx#L257) |
| Plans & Commerce | Payment gateways | `/payments` | [apps/web/src/components/AppShell.tsx:258](../apps/web/src/components/AppShell.tsx#L258) |
| Plans & Commerce | Invoices | `/invoices` | [apps/web/src/components/AppShell.tsx:259](../apps/web/src/components/AppShell.tsx#L259) |
| Plans & Commerce | Wallet transactions | `/wallets` | [apps/web/src/components/AppShell.tsx:260](../apps/web/src/components/AppShell.tsx#L260) |
| Plans & Commerce | Recharge requests | `/recharge-requests` | [apps/web/src/components/AppShell.tsx:261](../apps/web/src/components/AppShell.tsx#L261) |
| Plans & Commerce | Credit rules | `/credit-rules` | [apps/web/src/components/AppShell.tsx:262](../apps/web/src/components/AppShell.tsx#L262) |
| Plans & Commerce | WhatsApp rates | `/rates` | [apps/web/src/components/AppShell.tsx:263](../apps/web/src/components/AppShell.tsx#L263) |
| Plans & Commerce | Currency rates | `/currency-rates` | [apps/web/src/components/AppShell.tsx:264](../apps/web/src/components/AppShell.tsx#L264) |
| Plans & Commerce | Partner commissions | `/partner-commissions` | [apps/web/src/components/AppShell.tsx:265](../apps/web/src/components/AppShell.tsx#L265) |
| Plans & Commerce | Refer & earn payouts | `/customer-referrals` | [apps/web/src/components/AppShell.tsx:266](../apps/web/src/components/AppShell.tsx#L266) |
| Business setup | WhatsApp setup | `/platform-settings` | [apps/web/src/components/AppShell.tsx:272](../apps/web/src/components/AppShell.tsx#L272) |
| Business setup | Template library | `/template-starters` | [apps/web/src/components/AppShell.tsx:273](../apps/web/src/components/AppShell.tsx#L273) |
| Business setup | Chatbot starters | `/chatbot-starters` | [apps/web/src/components/AppShell.tsx:274](../apps/web/src/components/AppShell.tsx#L274) |
| Business setup | Display names | `/display-name-status` | [apps/web/src/components/AppShell.tsx:275](../apps/web/src/components/AppShell.tsx#L275) |
| Business setup | Number migrations | `/number-migrations` | [apps/web/src/components/AppShell.tsx:276](../apps/web/src/components/AppShell.tsx#L276) |
| Business setup | Custom domains | `/domains` | [apps/web/src/components/AppShell.tsx:277](../apps/web/src/components/AppShell.tsx#L277) |
| Business setup | Media storage | `/storage-config` | [apps/web/src/components/AppShell.tsx:278](../apps/web/src/components/AppShell.tsx#L278) |
| AI & Content | AI routing & defaults | `/ai-routing` | [apps/web/src/components/AppShell.tsx:284](../apps/web/src/components/AppShell.tsx#L284) |
| AI & Content | AI providers | `/ai-providers` | [apps/web/src/components/AppShell.tsx:285](../apps/web/src/components/AppShell.tsx#L285) |
| AI & Content | AI prompts | `/ai-prompts` | [apps/web/src/components/AppShell.tsx:286](../apps/web/src/components/AppShell.tsx#L286) |
| AI & Content | AI categories | `/ai-template-categories` | [apps/web/src/components/AppShell.tsx:287](../apps/web/src/components/AppShell.tsx#L287) |
| AI & Content | Website & sign-in content | `/cms` | [apps/web/src/components/AppShell.tsx:288](../apps/web/src/components/AppShell.tsx#L288) |
| Operations | Platform health | `/platform-health` | [apps/web/src/components/AppShell.tsx:294](../apps/web/src/components/AppShell.tsx#L294) |
| Operations | Platform monitor | `/platform-monitor` | [apps/web/src/components/AppShell.tsx:295](../apps/web/src/components/AppShell.tsx#L295) |
| Operations | Provider incidents | `/provider-routes` | [apps/web/src/components/AppShell.tsx:296](../apps/web/src/components/AppShell.tsx#L296) |
| Operations | Backup & releases | `/platform-operations` | [apps/web/src/components/AppShell.tsx:297](../apps/web/src/components/AppShell.tsx#L297) |
| Operations | Customer support | `/platform-support` | [apps/web/src/components/AppShell.tsx:298](../apps/web/src/components/AppShell.tsx#L298) |
| Operations | Audit logs | `/audit-logs` | [apps/web/src/components/AppShell.tsx:299](../apps/web/src/components/AppShell.tsx#L299) |
| Account setup | Platform staff | `/platform-staff` | [apps/web/src/components/AppShell.tsx:305](../apps/web/src/components/AppShell.tsx#L305) |
| Account setup | Email delivery | `/smtp-config` | [apps/web/src/components/AppShell.tsx:306](../apps/web/src/components/AppShell.tsx#L306) |
| Account setup | Google sign-in | `/google-login-config` | [apps/web/src/components/AppShell.tsx:307](../apps/web/src/components/AppShell.tsx#L307) |
| Account setup | Secret vault | `/secret-vault` | [apps/web/src/components/AppShell.tsx:308](../apps/web/src/components/AppShell.tsx#L308) |
| Account setup | Languages | `/languages` | [apps/web/src/components/AppShell.tsx:309](../apps/web/src/components/AppShell.tsx#L309) |

## Partner / White label Owner maximum

| Group | Screen | Route | Source line |
| --- | --- | --- | --- |
| Overview | Dashboard | `/partner/dashboard` | [apps/web/src/components/PartnerShell.tsx:239](../apps/web/src/components/PartnerShell.tsx#L239) |
| Overview | Customers | `/partner/customers` | [apps/web/src/components/PartnerShell.tsx:246](../apps/web/src/components/PartnerShell.tsx#L246) |
| Overview | Demo-to-Paid | `/partner/demos` | [apps/web/src/components/PartnerShell.tsx:253](../apps/web/src/components/PartnerShell.tsx#L253) |
| Commerce | Commissions | `/partner/commissions` | [apps/web/src/components/PartnerShell.tsx:260](../apps/web/src/components/PartnerShell.tsx#L260) |
| Commerce | Invoices | `/partner/invoices` | [apps/web/src/components/PartnerShell.tsx:267](../apps/web/src/components/PartnerShell.tsx#L267) |
| Commerce | Coupons | `/partner/coupons` | [apps/web/src/components/PartnerShell.tsx:274](../apps/web/src/components/PartnerShell.tsx#L274) |
| Commerce | Proposals | `/partner/proposals` | [apps/web/src/components/PartnerShell.tsx:281](../apps/web/src/components/PartnerShell.tsx#L281) |
| Commerce | Partner plan / Referral program / Plan & sign-in address | `/partner/plan` | [apps/web/src/components/PartnerShell.tsx:288](../apps/web/src/components/PartnerShell.tsx#L288) |
| Commerce | Wallet & Recharge | `/partner/wallet` | [apps/web/src/components/PartnerShell.tsx:295](../apps/web/src/components/PartnerShell.tsx#L295) |
| Commerce | Customer pricing / Reseller pricing / Messaging rates | `/partner/pricing` | [apps/web/src/components/PartnerShell.tsx:302](../apps/web/src/components/PartnerShell.tsx#L302) |
| Commerce | Payment gateways | `/partner/payment-gateways` | [apps/web/src/components/PartnerShell.tsx:303](../apps/web/src/components/PartnerShell.tsx#L303) |
| Customer operations | Customer connections | `/partner/channels` | [apps/web/src/components/PartnerShell.tsx:304](../apps/web/src/components/PartnerShell.tsx#L304) |
| Customer operations | Customer insights | `/partner/ai` | [apps/web/src/components/PartnerShell.tsx:311](../apps/web/src/components/PartnerShell.tsx#L311) |
| Management | Teams | `/partner/team-members` | [apps/web/src/components/PartnerShell.tsx:318](../apps/web/src/components/PartnerShell.tsx#L318) |
| Management | Support Tickets | `/partner/tickets` | [apps/web/src/components/PartnerShell.tsx:325](../apps/web/src/components/PartnerShell.tsx#L325) |
| Management | Partner Profile | `/partner/account` | [apps/web/src/components/PartnerShell.tsx:332](../apps/web/src/components/PartnerShell.tsx#L332) |
| Management | Notifications & Support | `/partner/support` | [apps/web/src/components/PartnerShell.tsx:339](../apps/web/src/components/PartnerShell.tsx#L339) |
| White label | White-label Setup | `/partner/whitelabel` | [apps/web/src/components/PartnerShell.tsx:346](../apps/web/src/components/PartnerShell.tsx#L346) |
| White label | Branded Android app | `/partner/android-app` | [apps/web/src/components/PartnerShell.tsx:353](../apps/web/src/components/PartnerShell.tsx#L353) |
| White label | Domain Health | `/partner/domains` | [apps/web/src/components/PartnerShell.tsx:360](../apps/web/src/components/PartnerShell.tsx#L360) |
| White label | Theme Builder | `/partner/theme` | [apps/web/src/components/PartnerShell.tsx:367](../apps/web/src/components/PartnerShell.tsx#L367) |
| White label | UI/Menu Manager | `/partner/menu` | [apps/web/src/components/PartnerShell.tsx:374](../apps/web/src/components/PartnerShell.tsx#L374) |
| White label | Product Access | `/partner/products` | [apps/web/src/components/PartnerShell.tsx:381](../apps/web/src/components/PartnerShell.tsx#L381) |
| Management | API keys | `/partner/api-keys` | [apps/web/src/components/PartnerShell.tsx:388](../apps/web/src/components/PartnerShell.tsx#L388) |
| Management | Audit Log | `/partner/audit` | [apps/web/src/components/PartnerShell.tsx:395](../apps/web/src/components/PartnerShell.tsx#L395) |

## Agent

| Group | Screen | Route | Source line |
| --- | --- | --- | --- |
| Agent | My Queue | `/agent/home` | [apps/web/src/components/AgentShell.tsx:29](../apps/web/src/components/AgentShell.tsx#L29) |
| Agent | Inbox | `/agent/inbox` | [apps/web/src/components/AgentShell.tsx:30](../apps/web/src/components/AgentShell.tsx#L30) |
| Agent | Tasks | `/agent/tasks` | [apps/web/src/components/AgentShell.tsx:31](../apps/web/src/components/AgentShell.tsx#L31) |
| Agent | My leads | `/agent/leads` | [apps/web/src/components/AgentShell.tsx:32](../apps/web/src/components/AgentShell.tsx#L32) |
| Agent | Schedule | `/agent/appointments` | [apps/web/src/components/AgentShell.tsx:33](../apps/web/src/components/AgentShell.tsx#L33) |

## Curated destinations restored during this pass

The initial source inventory materialized62 Customer and39 Owner Admin entries: these five explicit curated items lacked a matching base-registry item. The narrow repair adds those registry entries with the existing page roles, leaving channel/feature/product filters and platform-staff shortcut restrictions intact. Current source maxima are63 and43. Browser acceptance of the rebuilt candidate is recorded separately.

| Portal | Configured item | Curated source | Existing page |
| --- | --- | --- | --- |
| Customer | WhatsApp setup `/whatsapp-settings` | AppShell:222 | `apps/web/app/whatsapp-settings/page.tsx` |
| Super Admin | White-label customers `/white-label-customers` | AppShell:244 | `apps/web/app/white-label-customers/page.tsx` |
| Super Admin | Trials `/trials` | AppShell:247 | `apps/web/app/trials/page.tsx` |
| Super Admin | Partner applications `/partner-applications` | AppShell:248 | `apps/web/app/partner-applications/page.tsx` |
| Super Admin | Refer & earn payouts `/customer-referrals` | AppShell:266 | `apps/web/app/customer-referrals/page.tsx` |

WhatsApp setup also remains linked from WhatsApp Numbers (`whatsapp-numbers/page.tsx:281,306`). The repaired shortcuts expose the already existing pages; they add no provider action or API authorization.

## Logical aliases and workflow screens

Re-export aliases represent the same screen and must not inflate feature/screen counts:

| Sidebar alias | Same underlying screen |
| --- | --- |
| `/dashboard/inbox` | `/inbox` |
| `/dashboard/contacts` | `/contacts` |
| `/dashboard/campaigns` | `/campaigns` |
| `/dashboard/templates` | `/templates` |
| `/dashboard/ai-agents` | `/ai-agents` |
| `/dashboard/workflow-builder` | `/drip-sequences` |

`/dashboard/analytics`, `/dashboard/settings`, `/dashboard/support`, `/dashboard/billing` and `/dashboard/integrations` have their own page implementations. Existing `/broadcast` is a legacy Campaigns entry; preserve the workflow, do not count it as another broadcast feature.

Screens reached inside existing workflows:

| Parent | Additional screen / state | Opening rule |
| --- | --- | --- |
| Analytics & Reports | `/reports/overview`, `/reports/campaigns`, `/reports/conversations`, `/reports/agents`, `/reports/team`, `/reports/labels`, `/reports/inbox`, `/reports/csat`, `/reports/sla`, `/reports/bot` | Actual ReportsTabs links, `ReportsTabs.tsx:8`; separate tab pages, not all sidebar entries. |
| Contacts | `/contacts/<owned-id>/merge` | Select a current authorized contact; requires valid ID. |
| Templates | `/templates/create`, `?edit=<eligible-draft-id>`, `?starter=<starter-id>` | New template / eligible saved-draft Edit / starter selection. Library and detail can be dialogs rather than new routes. |
| Campaigns | `/broadcast/create`, `/campaigns/<owned-id>/report` | Create and per-campaign results; existing draft/current role required for mutable paths. |
| Chatbots & flows | `/flows/<owned-id>/edit`, `#reply-channels`, `/flows/<owned-id>/analytics` | Existing bot Open builder/Channels/analytics; do not substitute a guessed ID. New Bot is a dialog that creates the actual ID only on explicit Save. |
| Drip sequences | `/drip-sequences/<owned-id>/edit` | Current sequence editor; enrollment list and CSV are nested controls. |
| Chats by label | `/settings/labels?new=1`, `?new=1&parent=<owned-label-id>` | Add label/sublabel navigation; Inbox Rules links to existing automation settings. |
| WhatsApp Numbers | `/whatsapp-numbers/<owned-id>` with Overview/Connection/Settings and anchored PIN/read receipts/Flows key/dataset/reconnect | Current authorized number; a heading-only visit does not exercise its tabs or overlays. |
| Super Admin Customers | `/tenants/new`, `/tenants/<owned-id>`, `/white-label-customers/<owned-id>` | Existing create/detail paths; changes and support access have explicit permissions. |
| Voice | `/calling/flows/<owned-id>` | Existing saved voice flow; this route does not establish a live AI phone runtime. |
| Common header | `/security`, `/notifications`, `/mobile`, Help/Learn and page search / appearance / profile popovers | Role-specific header links; same Security route should be counted once per role inventory. |

## Existing control checks to rerun

The following files contain named button, modal, dropdown, form, stale-response and theme checks. This is a test inventory, not today's result. Most browser cases deliberately mock API responses; the separate normal-login/live-local-API sweep must establish actual page loading and saved state.

| Feature | Existing spec files | Examples of behavior covered |
| --- | --- | --- |
| Header / theme | `header-controls`, `semantic-controls`, `admin-control-appearance`, `payments-appearance` | Page search, role-aware navigation, profile/appearance popovers, keyboard dismissal, light/dark contrast and mobile bounds. |
| Inbox / commerce | `inbox-traffic`, `inbox-commerce`, `inbox-payments`, `inbox-plan-history`, `catalog-preferences` | Assignment/status/search, template/commerce pickers, insert vs send, catalog validation, unknown outcomes and retained read-only history. |
| Labels / Tasks / roles | `chat-label-sublists`, `labels-report`, `team-tasks`, `team-number-invite`, `workspace-operations` | Add/move label/sublabel, readable task dropdowns, create/status/delete confirmation, failed reads/writes and scoped invites. |
| Instagram / Facebook automation | `instagram-automation`, `comment-native-options` | Create/edit rule, explicit post scope, rotation/once-per-sender, native bot selection, supported moderation, save/reload, late reads/account changes. |
| Social | `social-publishing`, `social-post-editing`, `social-calendar`, `social-video`, `social-location` | Upload retention, Grid/Table/preview/clone, explicit delivery choice, edit/reschedule/revision, month calendar, video/Reel/YouTube/LinkedIn capabilities. |
| Marketing | `email-template-library`, `marketing-visual-schedule`, `marketing-editor-races`, `sms-status` | Email block order/preview/save/reuse, upload races, campaign draft/history, SMS templates/schedule/cancel and rejection draft retention. |
| Bots / flows / providers | `chatbot-list`, `chatbot-builder`, `flow-channel-bindings`, `ai-bot-list`, `ai-bot-channel-bindings`, `ai-provider-modules` | New/Edit, published/active gating, channel selection/conflict, versioning/simulator and provider capability UI. |
| Core WhatsApp | `campaign-creation`, `campaigns-workspace`, `campaign-list-layout`, `template-composer`, `template-list-actions`, `whatsapp-forms`, `whatsapp-number-*`, `whatsapp-primary-reconnect`, `whatsapp-setup-warnings` | Audience/message/review, real outcome labels, template formats/preview/drafts, forms/library/order and number setup/health/settings. |
| Contacts / Commerce / Integrations | `contact-bulk-import`, `contact-channel-identity`, `contact-merge`, `pipeline-views`, `commerce-starter-packs`, `shopify-hub`, `shiprocket-bindings`, `integration-feedback` | Import mapping/consent, source identity and chat opening, merge confirmation, pipeline view, connector setup/test/history feedback. |
| Admin | `admin-fleet`, `admin-plan-policy`, `admin-list-controls`, `admin-invoices`, `admin-review-delivery`, `platform-customer-directories`, `platform-finance-restoration`, `platform-support-workspace` | Existing account filters/details, plans policy vs prices, conflict handling, staff/read-only permissions, support and finance states. |
| Partner / White label | `partner-dashboard`, `partner-customers`, `partner-controls`, `partner-account-commerce`, `partner-retail-pricing`, `partner-merchant-payments`, `partner-android-app`, `white-label-setup` | Tier-aware controls, client management, saved branding, DNS/SSL readiness, sender test, quote confirmation and branded-app purchase/build states. |
| Agent | `agent-appearance`, `team-tasks`, shared Inbox specs | Presence/nav/mobile/theme, assigned task progression and assignment-restricted Inbox controls; does not establish every Agent page mutation. |
| Calling | `calling-workspace`, `call-assistant-voice`, `whatsapp-calling`, `whatsapp-calling-settings`, `whatsapp-calling-presentation` | Status/log filters/export, browser audio preview and incoming WhatsApp claim/accept/microphone cleanup; no automated Voice Campaign proof. |
| Account / public | `auth`, `security-settings`, `onboarding-workspace`, `browser-push`, `customer-support-queues`, `support-conversation`, `developer-docs`, landing/public/learn specs | Normal/login fixture distinctions, 2FA/provider link controls, setup/checklist, support dialogs, API key dialogs and public/mobile pages. |

## Fresh source findings and completion limits

1. The first actual sweep confirmed that Drip enrollment contact names opened a404 at nonexistent `/contacts/<id>`. The narrow repair uses existing `/dashboard/contacts?search=<encoded-phone>` and initializes Contacts search from a trimmed max80-character query. The existing list/API remains authoritative, with no invented detail page or database change. The10 cases in `screen-navigation-repairs.spec.ts` cover the contact click/reload/no-mutation path, bounded editable search and restored role/channel-scoped navigation; rebuilt browser results are separate.
2. Voice explicitly states automated dialling campaigns, AMD and live AI calling are unavailable (`apps/web/app/calling/page.tsx:423`). Existing call logs/monitor/browser calling are different capabilities.
3. Meta Ads CTWA service still describes a paused campaign/ad-set draft handoff (`apps/api/src/services/metaAds.service.ts:1132`). Full paid creative/ad lifecycle is not established by the Planner/Reporting UI.
4. Plan entitlements schema contains channel enabled/connection limits and connector allowlist/count only (`apps/api/src/services/planEntitlements.service.ts:13`). Broader monthly/execution/storage/voice/API usage quotas remain outside this policy.
5. LinkedIn dispatch still requires text-only Feed, no media/location (`socialPublish.service.ts:155`). Facebook Reel explicitly requires a separate upload workflow (`socialFacebook.ts:48`).
6. Supported Inbox transport registry is WhatsApp/Instagram/Facebook/Webchat (`channelAvailability.service.ts:4`). It must not be described as incoming Email/SMS/Telegram support.

The dated implementation report remains [3 December reference acceptance](REFERENCE_COMPLETION_2026-12-03.md). Historical missing-Grid/Table/Clone, Email visual editor, SMS scheduling, native channel controls and connection-policy claims are superseded by their current source, but local fixtures do not establish live Meta/Shopify/email/SMS/Ads delivery or production readiness.
