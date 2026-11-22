export const SUPPORT_GUIDES = [
  {
    id: "account",
    title: "Account and sign-in",
    summary: "Sign in, recover access, and manage two-step verification.",
    keywords: "login log password forgot reset email verify verification invite invitation otp 2fa authenticator security",
    steps: [
      "Use the email address tied to your workspace or team invitation. Check your inbox for any verification or invitation email.",
      "Use Forgot password on the login page to request a reset link. Once signed in, open Security to manage two-step verification.",
      "If an invitation has expired or your account has been suspended, contact your workspace administrator.",
    ],
    links: [{ label: "Open account security", href: "/security" }, { label: "Reset password", href: "/reset-password" }],
  },
  {
    id: "subscription",
    title: "Subscription and number slots",
    summary: "Find your software plan and request a plan change.",
    keywords: "pricing billing plan price payment invoices upgrade downgrade cancel renew limit capacity slots device subscription",
    steps: [
      "Open Billing to see your current software plan and the plans offered for your workspace. A plan request may need approval before it takes effect.",
      "Open WhatsApp Settings to see your number slots and current usage. Your primary number and enabled additional numbers count toward the configured limit.",
      "If your number uses direct Meta billing, manage its messaging payment method in WhatsApp Manager. The software plan is billed separately.",
    ],
    links: [{ label: "Open workspace billing", href: "/dashboard/billing" }, { label: "View number usage", href: "/whatsapp-settings" }],
  },
  {
    id: "team",
    title: "Agents and roles",
    summary: "Invite staff and understand who can see a conversation.",
    keywords: "agent agents team roles role assign assignment unassigned owner permissions access seats members invite staff supervisor",
    steps: [
      "As a business admin, open Team to invite a team lead or agent. Select the role and, if relevant, assign the person to a team.",
      "Business admins and team leads can review inbox conversations in their workspace. Agents can open conversations assigned to them.",
      "If an agent cannot open a conversation, check their workspace membership and the conversation's assignment.",
    ],
    links: [{ label: "Open team settings", href: "/settings/teams" }, { label: "Open inbox", href: "/inbox" }],
  },
  {
    id: "numbers",
    title: "WhatsApp numbers",
    summary: "Connect your primary number and check an inbox number.",
    keywords: "whatsapp number numbers phone add connect embedded signup primary secondary meta business waba webhook token billing registration health",
    steps: [
      "In WhatsApp Settings, use Connect with Meta when it is available. Choose the business and number you manage and complete any verification and registration steps Meta requests.",
      "Use WhatsApp Numbers to manage inbox labels and additional numbers. Health check shows information Meta reports for that number.",
      "After setup, confirm a controlled send and reply. For direct Meta billing, add or update the payment method in WhatsApp Manager.",
    ],
    links: [{ label: "Open WhatsApp Settings", href: "/whatsapp-settings" }],
  },
  {
    id: "mobile",
    title: "Android and iOS",
    summary: "Open your inbox on a phone and check native app availability.",
    keywords: "mobile android ios iphone ipad apk app install download native device store push notifications browser",
    steps: [
      "Open the inbox in your phone's browser and sign in with the same workspace account.",
      "For Android, download the standalone Inbox preview from the mobile guide. On iPhone, use Safari or ask Support about a signed native build.",
      "Swipe between Android Welcome screens. Android 13 or later may ask for notification permission when you first open the app.",
      "To set up alerts later, sign in, open Notification settings from the Inbox account menu, then tap Set up alerts. WhatsApp message alerts depend on device permission, server notification setup, and the conversations your account can access.",
    ],
    links: [
      { label: "Download Android preview", href: "/mobile" },
      { label: "Open the mobile-friendly inbox", href: "/inbox" },
    ],
  },
  {
    id: "api",
    title: "API and webhooks",
    summary: "Find the exact API reference, OpenAPI file, and webhook quickstart.",
    keywords: "developer api docs openapi rest endpoint endpoints key keys token webhook webhooks zapier make n8n integrations sdk curl auth",
    steps: [
      "Use the API reference for routes and payloads. The workspace API is under /api/public/v1.",
      "In Developer, create a scoped workspace key and download the OpenAPI JSON. Verify the key against GET /api/public/v1/status.",
      "Use the public quickstart for the named flow webhook request and its event ID rules. Keep API keys and signing secrets in your integration's secure settings.",
    ],
    links: [
      { label: "Open API reference", href: "/api-docs" },
      { label: "Open Developer and OpenAPI JSON", href: "/developer" },
      { label: "Open API and webhook quickstart", href: "/docs#api" },
    ],
  },
] as const;

export const SUPPORT_QUESTION_MAX_LENGTH = 240;
export type SupportGuideId = (typeof SUPPORT_GUIDES)[number]["id"];

export type SupportAnswer =
  | { status: "answered"; answer: string; guideIds: SupportGuideId[] }
  | { status: "no_answer" | "unavailable" | "credits_required" };
