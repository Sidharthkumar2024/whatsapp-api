import { SUPPORT_GUIDES } from "@nexaflow/shared";
import { GUIDE_DETAILS, type LearnGuideDetails } from "./guideDetails";

export type Guide = {
  id: string;
  title: string;
  summary: string;
  keywords: string;
  level?: "beginner" | "advanced";
  tutorial?: boolean;
  steps: readonly string[];
  links: readonly { label: string; href: string }[];
  details?: LearnGuideDetails;
};

const [account, subscription, team, numbers, mobile, api] = SUPPORT_GUIDES;

export const LEARN_TOPICS = [
  {
    id: "getting-started",
    title: "Getting started",
    description: "Set up your business account and handle your first WhatsApp conversation.",
    guides: [
      {
        id: "first-conversation",
        title: "Send your first WhatsApp reply",
        summary: "Connect a number, send a test message to it and reply from Inbox.",
        keywords: "quick start onboarding connect first message send inbox setup",
        level: "beginner",
        tutorial: true,
        steps: [
          "Open your setup checklist and finish the account and business details.",
          "In WhatsApp Settings, connect a number you manage. Complete any registration steps Meta asks for and check the number’s health.",
          "Send a message to that number from an authorized test phone. Open Inbox, select the connected number and reply to the test conversation.",
          "Check the reply on the test phone. If the reply window has closed, use a Meta-approved template.",
        ],
        links: [{ label: "Open setup checklist", href: "/onboarding" }, { label: "Open Inbox", href: "/inbox" }],
      },
      numbers, account, team, subscription, mobile,
    ],
  },
  {
    id: "inbox-team",
    title: "Inbox & team",
    description: "Understand number settings and the tools available to your team.",
    guides: [{
      id: "connected-channels", title: "Connect channels and choose the right Inbox",
      summary: "Review WhatsApp, Instagram, Messenger and website chat connections and keep number and team access in view.",
      keywords: "channels connected inbox whatsapp instagram messenger facebook website webchat number roles assignment email sms",
      level: "beginner", tutorial: true,
      steps: [
        "Open Connected channels to review the saved connections available to your business account. A saved connection is separate from a live provider health check.",
        "Use WhatsApp setup for a number you manage. Complete Meta requirements and recheck messaging health. For Instagram or Messenger, review the connected account and required provider permissions in the relevant channel settings.",
        "Open the intended channel and conversation in Inbox. WhatsApp replies must use the conversation’s receiving number, the operator’s number access and the available service window.",
        "Check assignment before asking an Agent to reply. A connection does not grant a teammate access to every customer or number.",
        "Use an authorized test contact to verify an incoming message, manual reply and delivery result. Email campaigns and SMS remain separate modules; they are not enabled as two-way shared Inbox channels by this guide.",
      ],
      links: [{ label: "Open Connected channels", href: "/channels" }, { label: "Open Inbox", href: "/inbox" }, { label: "Review WhatsApp setup", href: "/whatsapp-settings" }, { label: "Instagram and Facebook automation", href: "/instagram" }],
    }, {
      id: "whatsapp-calling", title: "WhatsApp Calling (Beta)",
      summary: "Set a number’s calling hours and routing, choose how your panel rings, and answer an incoming call after activation.",
      keywords: "calling call audio voice answer microphone mute unmute hang up play incoming browser Android foreground demo beta phone enabled disabled status recent calls end unconfirmed timezone hours holiday closed dates team agents routing ringtone ring panel pending recheck retry",
      level: "beginner", tutorial: true,
      steps: [
        "Ask your platform administrator to activate calling only after the Meta eligibility, webhook and audio setup have been checked. It is off by default. Sign in as a permitted Business Admin, Team Lead or Agent with access to the receiving number and conversation. Use HTTPS in a supported browser, or the native Android 0.2.1 Calling preview with the app open in the foreground. A portal deployment or APK installation alone does not activate calls.",
        "As a Business Admin, open WhatsApp Numbers, choose the intended number and open Calling. Press Check calling status. Enable calling or Disable calling changes Meta’s number setting only: wait for confirmation and check again. Browser answering availability is shown separately. Do not enable a number before its provider and audio setup are ready.",
        "When calling is activated, open Hours, routing and call button from the number’s Calling tab, or Calling settings in WhatsApp calls. Choose whether to show the call button on WhatsApp. Select Any time, Business hours or Custom hours and an explicit time zone. Custom hours allow two non-overlapping same-day ranges per day; Business hours saves a snapshot of the workspace schedule. Add up to 20 local closed dates. These dates restrict Nexa Flow answering; existing Meta holiday-hour overrides are preserved. Save calling settings and wait for Saved and rechecked at Meta. If confirmation is pending, use Recheck at Meta or explicitly Retry pending settings before making another change.",
        "In Ring the right people, choose Everyone with call access, A team or Chosen agents. Select a workspace team or search for permitted active members. Existing chat assignment, number access and the Answer WhatsApp calls permission still apply; routing never grants access. When nobody is available can Let it ring or Decline when unavailable. An unknown panel connection does not cause an automatic decline. Callers without a linked chat currently require a Business Admin.",
        "In WhatsApp calls, set Ring my panel for each accessible number. This changes only your own incoming-prompt preference, not who may answer. For audible browser ringing, click Enable ringtone in this tab; use Ringtone on — mute to stop it. Sound is not enabled automatically and is separate from microphone permission. Native Android reports availability while authorized, online and in the foreground; these controls do not provide locked-phone or background ringing.",
        "When an incoming call appears, check its caller and receiving number, choose Answer and allow microphone access. The microphone stays muted until the server confirms Meta’s acceptance and Connected appears. During a confirmed call, use Mute or Unmute; in the browser use Play call audio if autoplay is blocked. Open chat keeps the browser call in its original tab. Hang up stops local audio immediately, but provider end confirmation may still be pending. Leaving the Android app’s foreground stops its call audio.",
        "Review Recent calls. The browser filters by accessible number or call status and shows the latest 50 visible calls plus up to 10 of your ongoing calls. This is a bounded recent list, not a full date-range report, export or recording. End confirmation pending or End unconfirmed means Meta has not confirmed termination; ask your administrator to review the provider state. An unanswered call does not extend the WhatsApp text-reply window.",
        "In the separate Calling demo, choose Simulate incoming call. Try Answer, Mute, Unmute and End call, or Decline while it is ringing. The demo uses no audio or WhatsApp connection. It does not verify real browser or Android calls, Meta eligibility or an iPhone build.",
      ],
      links: [{ label: "Open WhatsApp Numbers", href: "/whatsapp-numbers" }, { label: "Review WhatsApp connection", href: "/whatsapp-settings" }, { label: "Open Business hours", href: "/settings/business-hours" }, { label: "Get the native app", href: "/mobile" }],
    }, {
      id: "ai-voice-preview", title: "Test an AI Call Assistant’s voice",
      summary: "Speak a short sample and listen to a reply using your assistant’s instructions.",
      keywords: "ai calling voice preview microphone sarvam shubh hindi english openai chatgpt claude gemini speech text transcript",
      level: "beginner", tutorial: true,
      steps: [
        "Ask your platform administrator for Voice Preview access. In Integrations → AI providers, choose OpenAI, Claude or Gemini. Save your workspace API key, choose a chat model and select Voice Preview under Modules.",
        "Open Account → AI Call Assistants → New assistant. Choose a role and a connected AI model, or leave the model at Choose later to save a draft. Add the instructions you want to try, save, then choose Test voice for that assistant.",
        "Select Hindi or English and the AI model. Choose Record voice, grant microphone access and speak a short sample. Stop recording when you finish. Choose Send for preview to share the clip, or Discard clip to clear it.",
        "Read the transcript and the assistant’s reply, then play the audio. Voice Preview uses Sarvam Shubh for speech and your selected model for the reply. Customer calls and actions are outside this browser test.",
      ],
      links: [{ label: "Open AI Call Assistants", href: "/call-assistants" }, { label: "Open AI providers", href: "/ai-providers" }],
    }],
  },
  {
    id: "advanced-workflows",
    title: "Advanced workflows",
    description: "Build automations, run campaigns and collect answers in WhatsApp.",
    guides: [
      {
        id: "contacts-and-audience",
        title: "Prepare contacts for a campaign",
        summary: "Import contacts and choose a broadcast audience with WhatsApp opt-in.",
        keywords: "audience contacts csv tags groups opt-in consent",
        steps: [
          "Add or import contacts in Contacts. Keep each contact’s phone number in international format.",
          "Choose a CSV, pasted numbers, or a saved contact group in the Audience step. Review WhatsApp opt-in before selecting recipients.",
        ],
        links: [{ label: "Open Contacts", href: "/dashboard/contacts" }, { label: "Create a broadcast", href: "/broadcast/create" }],
      },
      {
        id: "greetings-and-away",
        title: "Greetings and away messages",
        summary: "Welcome customers on their first message and answer outside business hours.",
        keywords: "greeting welcome away holiday business hours timezone out of office auto reply",
        level: "beginner",
        tutorial: true,
        steps: [
          "Set your workspace’s time zone and opening hours in Business Hours.",
          "Open Welcome & away messages. Enable a welcome message, enter the text or select a flow, and save.",
          "Enable an away message, write the reply and choose how often it may repeat. Test the first message and an after-hours message using a test contact.",
        ],
        links: [{ label: "Open Welcome & away", href: "/settings/auto-replies" }, { label: "Open Business Hours", href: "/settings/business-hours" }],
      },
      {
        id: "campaigns",
        title: "Create and review a campaign",
        summary: "Use an approved template, select an opted-in audience and read the delivery report.",
        keywords: "template campaign broadcasts audience opted in schedule csv recipients reports send delivery",
        level: "advanced",
        tutorial: true,
        steps: [
          "Create a draft in Templates or start from the library. Submit the template for Meta approval and check the result before using it in a campaign.",
          "In Campaigns, open New campaign. Choose your schedule, audience and approved template. Fill in the template’s variables.",
          "Review the sending number, recipients, message and schedule. Start with an authorized test audience, then check the campaign report.",
        ],
        links: [{ label: "Open Templates", href: "/templates" }, { label: "Open Campaigns", href: "/dashboard/campaigns" }],
      },
      {
        id: "chatbot-builder",
        title: "Build and test a chatbot",
        summary: "Connect a trigger to actions, test a draft and publish when it is ready.",
        keywords: "automation trigger keyword chatbot flow builder version publish test branch",
        level: "advanced",
        tutorial: true,
        steps: [
          "Open Flows and create or open a chatbot. Choose when it should run and connect the trigger to the first action.",
          "Add the messages and conditions you need. Check the next step on each branch.",
          "Use Test with a sample message to try the draft, then publish the version you want to run and activate the flow.",
        ],
        links: [{ label: "Open Flow Builder", href: "/flows" }, { label: "Open Automation Rules", href: "/settings/automation" }],
      },
      {
        id: "whatsapp-forms",
        title: "Build a WhatsApp form",
        summary: "Design a form, preview its screens and review answers in the editor.",
        keywords: "whatsapp flows forms native multi screen publish meta import response answers",
        level: "advanced",
        tutorial: true,
        steps: [
          "Create a form draft and add its screens and fields. Use the preview to check the screen order and required fields.",
          "Save and publish the form when your Meta account and sending number are ready.",
          "Send the published form to an authorized test conversation, submit a response, and review the answers from the form editor.",
        ],
        links: [{ label: "Open WhatsApp forms", href: "/whatsapp-forms" }],
      },
      {
        id: "knowledge-base",
        title: "Prepare a knowledge base for AI replies",
        summary: "Organize source material and use it to support workspace answers.",
        keywords: "ai knowledge base source answers assistant provider",
        steps: [
          "Open Knowledge Base and review the information you want an assistant to use.",
          "In AI Agents, review the agent’s instructions and available knowledge sources before testing answers in your workspace.",
        ],
        links: [{ label: "Open Knowledge Base", href: "/knowledge-base" }, { label: "Open AI Agents", href: "/dashboard/ai-agents" }],
      },
      {
        id: "sales-pipeline",
        title: "Organize leads in the sales pipeline",
        summary: "Review stages and update deals as conversations progress.",
        keywords: "sales pipeline deals leads stages kanban crm",
        steps: [
          "Open Sales pipeline and choose the pipeline you want to work in.",
          "Open a deal to review its details, then update the stage when its status changes.",
        ],
        links: [{ label: "Open Sales pipeline", href: "/pipelines" }],
      },
      {
        id: "commerce",
        title: "Review orders and catalog settings",
        summary: "Find WhatsApp orders and manage what appears on the connected number’s profile.",
        keywords: "catalog products commerce orders payment cart whatsapp",
        steps: [
          "Open Commerce and review orders by their current status.",
          "Open Catalog and select your WhatsApp number before reviewing its catalog visibility and cart settings.",
        ],
        links: [{ label: "Open Commerce", href: "/commerce" }],
      },
      {
        id: "integrations",
        title: "Connect a business integration",
        summary: "Find connector setup and review which events can start a flow.",
        keywords: "shopify woocommerce shiprocket zapier make integration google sheets incoming webhook",
        steps: [
          "Open Integrations and choose a connector available to your workspace.",
          "Follow the connector’s setup. Check the connected account and verify a test event before relying on the automation.",
        ],
        links: [{ label: "Open Integrations", href: "/dashboard/integrations" }],
      },
      {
        id: "shopify-commerce", title: "Set up Shopify events and product imports",
        summary: "Check store readiness, register supported webhooks, import catalog variants and prepare consented order or checkout automation.",
        keywords: "shopify hub store commerce webhook setup orders paid fulfilled failed checkout abandoned cart products variants catalog import scopes consent",
        level: "advanced", tutorial: true,
        steps: [
          "As a Business Admin with Integrations access, connect the store in Integrations using its myshopify.com domain. Complete approval in Shopify and return to Shopify hub. A disabled or unavailable connection must be resolved first.",
          "Select the intended store and refresh Webhook readiness. Review every topic and issue. A public HTTPS callback and the provider’s required access must be available before setup can run.",
          "Click Set up webhooks. Read the topic-level results, including missing permissions, unavailable topics or partial failures. Refresh and explicitly retry when appropriate; matching subscriptions are preserved. Subscription registration does not verify a live event or send a WhatsApp message.",
          "For product import, check import readiness and choose a destination catalog. Click Import product page, inspect imported, updated, unchanged, skipped and conflict counts, then request the next page if needed. This copies variants into Nexa Flow; it does not change Shopify or publish to Meta.",
          "Review the existing Shopify starter pack or chatbot library for order created, paid, fulfilled and payment-failed triggers. Imports remain drafts. For abandoned checkout reminders, choose an approved marketing template, a positive delay and customers with recorded WhatsApp consent.",
          "Before activation, use an authorized test store and recipient to verify the signed event, selected flow and actual delivery separately. Checkout reminders must recheck the same open checkout and matching phone with Shopify. A matching purchase stops that checkout’s later reminders.",
        ],
        links: [{ label: "Open Shopify hub", href: "/integrations/shopify" }, { label: "Manage store connection", href: "/dashboard/integrations" }, { label: "Open chatbot library", href: "/chatbot" }, { label: "Checkout reminder setup", href: "/auto-reminders?recipe=abandoned-cart" }, { label: "Review catalog", href: "/commerce" }],
      },
      {
        id: "comment-to-dm", title: "Create Instagram and Facebook Comment to DM rules",
        summary: "Choose posts, keyword or AI intent matching and an optional WhatsApp continuation while reviewing provider limits.",
        keywords: "instagram facebook comment dm ai intent byok keyword recent posts private reply public acknowledgement whatsapp link number",
        level: "advanced", tutorial: true,
        steps: [
          "Connect the correct Instagram account and Facebook Page with the required provider permissions. Open Instagram and Facebook automation and select the Comment trigger.",
          "Choose Instagram, Facebook or both, then explicitly load recent posts or enter the intended post IDs. Review the selected posts before saving a rule.",
          "Choose a keyword match or describe a customer intent in up to 300 characters. Keyword and catch-all rules take precedence over AI intent. Intent matching runs only for eligible inbound comments, with the configured AI provider, spending controls, hourly limits and confidence checks.",
          "Write the private or public reply. If you add a WhatsApp continuation, explicitly select an active number in the same business account and optionally provide an opening message of up to 200 characters. The link opens a chat the customer can choose to send; it does not start a chatbot automatically.",
          "Use Test keyword rules for deterministic keyword checks. This sandbox does not run AI, apply platform or post filters, or verify real provider delivery. Saving an enabled rule can reply to new matching comments, so use a controlled test post and account before opening the rule to customers.",
          "Review rule hits and the reply log. Verify an authorized real comment and its provider result separately. A recorded rule or successful sandbox test is not proof that Instagram, Facebook or WhatsApp delivered a reply.",
        ],
        links: [{ label: "Open Comment to DM", href: "/instagram" }, { label: "Review AI providers", href: "/ai-providers" }, { label: "Review WhatsApp numbers", href: "/whatsapp-numbers" }],
      },
      {
        id: "growth-tools",
        title: "Make it easier for customers to start a chat",
        summary: "Create a website widget or a WhatsApp QR code for a number you manage.",
        keywords: "growth widget qr code click to chat website link",
        steps: [
          "Open Growth tools and choose the WhatsApp number customers should contact.",
          "Configure the widget or QR code. Open the generated link and check that it reaches the intended number before sharing it.",
        ],
        links: [{ label: "Open Growth tools", href: "/chat-widgets" }, { label: "Open QR Codes", href: "/qr-codes" }],
      },
    ],
  },
  {
    id: "developer-api",
    title: "Developer API",
    description: "Authenticate a workspace integration, inspect endpoints and connect webhooks.",
    guides: [api],
  },
] satisfies readonly { id: string; title: string; description: string; guides: readonly Guide[] }[];

export const LEARN_GUIDES: readonly Guide[] = LEARN_TOPICS.flatMap(({ guides }) => guides as readonly Guide[])
  .map((guide) => ({ ...guide, details: GUIDE_DETAILS[guide.id] }));

export const LEARN_CATEGORIES = [
  { id: "getting-started", title: "Getting started", guideIds: ["first-conversation", "account", "subscription", "mobile"] },
  { id: "connect-number", title: "Connect your number", guideIds: ["numbers"] },
  { id: "inbox-team", title: "Inbox & team", guideIds: ["team", "first-conversation", "connected-channels", "whatsapp-calling"] },
  { id: "contacts-audience", title: "Contacts & audience", guideIds: ["contacts-and-audience"] },
  { id: "templates", title: "Templates", guideIds: ["campaigns"] },
  { id: "campaigns-analytics", title: "Campaigns & analytics", guideIds: ["campaigns"] },
  { id: "automation", title: "Automation & chatbot builder", guideIds: ["greetings-and-away", "chatbot-builder", "comment-to-dm"] },
  { id: "whatsapp-flows", title: "WhatsApp Flows", guideIds: ["whatsapp-forms"] },
  { id: "ai-knowledge", title: "AI & knowledge base", guideIds: ["knowledge-base", "ai-voice-preview"] },
  { id: "sales-pipeline", title: "Sales pipeline", guideIds: ["sales-pipeline"] },
  { id: "commerce-payments", title: "Commerce & payments", guideIds: ["commerce", "shopify-commerce"] },
  { id: "integrations", title: "Integrations", guideIds: ["integrations", "shopify-commerce", "connected-channels", "comment-to-dm"] },
  { id: "growth-tools", title: "Growth tools", guideIds: ["growth-tools"] },
  { id: "developer-api", title: "Developer API", guideIds: ["api"] },
] as const;
