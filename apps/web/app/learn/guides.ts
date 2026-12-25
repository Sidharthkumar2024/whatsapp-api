import { SUPPORT_GUIDES } from "@nexaflow/shared";
import { GUIDE_DETAILS, type LearnGuideDetails } from "./guideDetails";
import { LESSON_GUIDES } from "./lessonGuides";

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

const PARTNER_GUIDE_IDS = ["partner-customers", "partner-pricing", "partner-support", "white-label", "white-label-domain"] as const;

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
          "From Home, choose Connect now in Connect WhatsApp Business. Authorize the intended Meta business, WABA and phone number, then review the saved connection in WhatsApp Settings. Complete any phone registration and customer Meta payment steps before checking messaging health.",
          "Send a message to that number from an authorized test phone. Open Inbox, select the connected number and reply to the test conversation.",
          "Check the reply on the test phone. If the reply window has closed, use a Meta-approved template.",
        ],
        links: [{ label: "Open Home", href: "/dashboard" }, { label: "Open setup checklist", href: "/onboarding" }, { label: "Open Inbox", href: "/inbox" }],
      },
      {
        id: "meta-whatsapp-connect",
        title: "Connect WhatsApp Business from Home",
        summary: "Authorize your own Meta business and number, then finish phone registration, direct Meta billing and a controlled conversation check.",
        keywords: "meta whatsapp cloud api home connect now embedded signup waba phone number registration pin own card customer payment direct billing credit line cancel popup setup approval",
        level: "beginner",
        tutorial: true,
        steps: [
          "Sign in as a Business Admin and open Home. Review Connect WhatsApp Business. Use this flow for Cloud API setup; the existing WhatsApp Business app and provider-move options have separate prerequisites in WhatsApp Settings. Open those instructions before changing an existing number.",
          "When setup is ready, click Connect now to open Meta. Sign in with an account allowed to manage the intended business, then explicitly authorize and select the WABA and phone number. Loading the page does not open Meta or grant permission. Keep provider sign-in, verification codes and secrets in the authorized provider flow.",
          "Wait for the selected account and number to be checked and saved. A pending popup is not a connected number. While waiting for Meta authorization, use Cancel or the popup-help retry when needed. Once the save starts, wait for its result; cancellation is no longer offered. After a successful save, review the primary connection in WhatsApp Settings; a loading, error or cancelled step does not establish provider approval or messaging readiness.",
          "Check that the number shows as registered. Nexadly registers it with Meta after you connect; enter your two-step PIN only if the page asks for it. Manage the customer's own payment method in WhatsApp Manager for direct Meta charges. Nexadly does not attach a shared credit line through this flow. Nexadly software charges remain separate. Connecting does not add a payment card.",
          "Recheck the number's messaging health, webhook status and any Meta payment warning. Use an authorized test phone to verify an incoming message and a manual reply in Inbox. Provider permission, business or app approval, delivery and any later automation must each be confirmed separately.",
        ],
        links: [{ label: "Open Home", href: "/dashboard" }, { label: "Review primary WhatsApp connection", href: "/whatsapp-settings#primary-connection" }, { label: "Open Inbox", href: "/inbox" }],
      },
      {
        id: "choose-billing-period", title: "Choose monthly, quarterly or yearly billing",
        summary: "Compare software totals, team capacity and direct Meta billing before paying.",
        keywords: "plans pricing billing monthly quarterly annual yearly GST Meta subscription seats numbers checkout", level: "beginner", tutorial: true,
        steps: [
          "Open Pricing and choose Monthly, Quarterly or Yearly. Quarterly pays for three calendar months and Yearly pays for twelve.",
          "Compare connected WhatsApp numbers, agent seats, contacts, workflows and API access. Plan packages have different limits.",
          "Select the exact plan and period. Sign up free or sign in, then review the selected offer in Billing.",
          "Confirm the full period amount, applicable GST, renewal date and payment gateway before paying. Activation follows verified payment.",
          "For an eligible direct WhatsApp connection, add your payment method in WhatsApp Manager. Meta messaging charges are separate from Nexadly software.",
          "Existing paid terms retain their original subscription. Contact support if changing billing periods is unavailable. Review any enabled template delivery fee in Billing.",
        ], links: [{label:"Compare public plans",href:"/pricing"},{label:"Open Billing",href:"/dashboard/billing"}],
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
        "Open Connected channels to review the saved connections available to your business account. A saved connection is separate from a live provider health check. Its Social Publishing connections are separate from the Instagram DM and Messenger Inbox account setup.",
        "For WhatsApp, use Home → Connect now, then finish registration and direct customer Meta billing in WhatsApp Settings. For Instagram DMs or Messenger, open Connected channels, choose Connect now on that channel, approve message access in Meta and select the account. Messages are then sent to your inbox automatically. Connecting an account for posts does not connect its messages.",
        "Open the intended channel and conversation in Inbox. WhatsApp replies must use the conversation’s receiving number, the operator’s number access and the available service window.",
        "Check assignment before asking an Agent to reply. A connection does not grant a teammate access to every customer or number.",
        "Use an authorized test contact to verify an incoming message, manual reply and delivery result. Email campaigns and SMS remain separate modules; they are not enabled as two-way shared Inbox channels by this guide.",
      ],
      links: [{ label: "Open Connected channels", href: "/channels" }, { label: "Open Inbox", href: "/inbox" }, { label: "Review WhatsApp setup", href: "/whatsapp-settings" }, { label: "Instagram and Facebook automation", href: "/instagram" }],
    }, {
      id: "whatsapp-calling", title: "WhatsApp Calling (Beta)",
      summary: "Set a number’s calling hours and routing, choose how your panel rings, answer calls, and call customers who allow it.",
      keywords: "calling call outgoing permission audio voice answer microphone mute unmute hang up play incoming browser Android foreground demo beta phone enabled disabled status recent calls end unconfirmed timezone hours holiday closed dates team agents routing ringtone ring panel pending recheck retry",
      level: "beginner", tutorial: true,
      steps: [
        "Ask your platform administrator to activate calling only after the Meta eligibility, webhook and audio setup have been checked. It is off by default. Sign in as a permitted Business Admin, Team Lead or Agent with access to the receiving number and conversation. Use HTTPS in a supported browser, or the native Android Calling preview with the app open in the foreground. A portal deployment or APK installation alone does not activate calls.",
        "As a Business Admin, open WhatsApp Numbers, choose the intended number and open Calling. Press Check calling status. Enable calling or Disable calling changes Meta’s number setting only: wait for confirmation and check again. Browser answering availability is shown separately. Do not enable a number before its provider and audio setup are ready.",
        "When calling is activated, open Hours, routing and call button from the number’s Calling tab, or Calling settings in WhatsApp calls. Choose whether to show the call button on WhatsApp. Select Any time, Business hours or Custom hours and an explicit time zone. Custom hours allow two non-overlapping same-day ranges per day; Business hours saves a snapshot of the workspace schedule. Add up to 20 local closed dates. These dates restrict Nexadly answering; existing Meta holiday-hour overrides are preserved. Save calling settings and wait for Saved and rechecked at Meta. If confirmation is pending, use Recheck at Meta or explicitly Retry pending settings before making another change.",
        "In Ring the right people, choose Everyone with call access, A team or Chosen agents. Select a workspace team or search for permitted active members. Existing chat assignment, number access and the Answer WhatsApp calls permission still apply; routing never grants access. When nobody is available can Let it ring or Decline when unavailable. An unknown panel connection does not cause an automatic decline. Callers without a linked chat currently require a Business Admin.",
        "In WhatsApp calls, set Ring my panel for each accessible number. This changes only your own incoming-prompt preference, not who may answer. For audible browser ringing, click Enable ringtone in this tab; use Ringtone on — mute to stop it. Sound is not enabled automatically and is separate from microphone permission. Native Android reports availability while authorized, online and in the foreground; these controls do not provide locked-phone or background ringing.",
        "When an incoming call appears, check its caller and receiving number, choose Answer and allow microphone access. The microphone stays muted until the server confirms Meta’s acceptance and Connected appears. During a confirmed call, use Mute or Unmute; in the browser use Play call audio if autoplay is blocked. Open chat keeps the browser call in its original tab. Hang up stops local audio immediately, but provider end confirmation may still be pending. Leaving the Android app’s foreground stops its call audio.",
        "To call a customer, open their WhatsApp chat in the web Inbox and choose Call on WhatsApp. Meta connects the call only if the customer allows calls, so choose Ask permission first when it is offered. When they allow it, choose Call now and let your browser use the microphone. Meta limits how often you can ask and call.",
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
          "For product import, check import readiness and choose a destination catalog. Click Import product page, inspect imported, updated, unchanged, skipped and conflict counts, then request the next page if needed. This copies variants into Nexadly; it does not change Shopify or publish to Meta.",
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
    id: "marketing-channels",
    title: "Marketing & channel automation",
    description: "Prepare SMS and email campaigns, publish social posts and configure channel-specific chatbots.",
    guides: [
      {
        id: "sms-marketing", title: "Prepare and schedule SMS marketing",
        summary: "Save your gateway, reuse SMS templates and review single-recipient or segment schedules.",
        keywords: "sms text message marketing twilio native account sid auth token from msg91 generic json proxy gateway sender templates schedule segment unknown delivery gsm7 encoding",
        level: "beginner", tutorial: true,
        steps: [
          "As a Business Admin with team-management access, open SMS marketing → Provider settings. For a direct Twilio connection, choose Twilio native and enter Twilio Account SID, Twilio Auth Token and Twilio From number with + and its country code. The official endpoint is fixed; no Gateway URL is needed. Choose Generic JSON gateway for your own JSON proxy. Existing Twilio JSON proxy (saved) and MSG91 JSON proxy (saved) settings keep their proxy behavior and are not automatically converted. The gateway starts disabled; an incomplete native setup can be saved while disabled.",
          "Open Templates & schedule to save a named SMS template, or load a saved template into the composer. Review recipient consent and opt-outs before selecting a test recipient or an existing segment. The message counter estimates encoded SMS parts, including GSM-7 extension characters such as ^ and € that use two encoding units; Unicode can change the part count. It is not a final carrier invoice.",
          "Complete and enable the saved provider before sending. Saved Twilio credentials stay masked; leave credential fields blank only to keep an existing native configuration, and enter fresh native credentials when switching from a proxy. Use Send a test SMS only for an authorized international recipient; Twilio trial accounts need a verified recipient. Sending and scheduling require campaign-send permission, campaign access and an enabled saved gateway. A saved template never sends automatically.",
          "In Templates & schedule, choose one recipient or one segment, enter a future browser-local time within the next year and select Schedule SMS. A segment schedule supports up to 500 recipients. Cancel an unclaimed scheduled message when needed; cancellation cannot recall a message already handed to the gateway.",
          "Review Message history and scheduled-message status. SENT means gateway acceptance, not a confirmed handset delivery receipt. UNKNOWN means acceptance was not confirmed: inspect the provider before making another attempt. There is no automatic retry of an uncertain send or two-way SMS Inbox in this workflow.",
        ],
        links: [{ label: "Open SMS marketing", href: "/sms" }, { label: "Review contacts", href: "/dashboard/contacts" }, { label: "Review segments", href: "/segments" }],
      },
      {
        id: "email-marketing", title: "Design and schedule an email campaign",
        summary: "Build plain-text or visual-block emails, save a campaign draft and follow recipient outcomes.",
        keywords: "email marketing campaign visual designer blocks image button subject template schedule unsubscribe smtp accepted unknown",
        level: "beginner", tutorial: true,
        steps: [
          "As a Business Admin with team-management and campaign-send access, open Email marketing and review sender readiness. This read-only check reports configured transport and sender information without sending an email. If setup is missing, contact Support; saving a campaign draft remains possible, but Queue, Schedule and Start require a configured mail transport. Readiness is not proof that a customer received an email.",
          "In Compose, choose an existing segment and enter a subject. Choose Plain text or Visual blocks. Use the visual editor to arrange supported content and workspace-uploaded images, then review the rendered preview. Loading a template asks before replacing a nonempty campaign.",
          "Use Templates to save reusable content separately from a campaign. Save campaign draft captures the selected audience and content without sending. A campaign supports up to 500 eligible contacts; duplicate email addresses are collapsed and opted-out addresses are excluded.",
          "Review the audience, subject and preview. Choose Queue now or Schedule for later with a future browser-local time within the next year, then explicitly Send campaign or Schedule campaign. A saved draft starts only through its own explicit action in Campaign history.",
          "Open Campaign history and recipient outcomes. Pending deliveries can be cancelled; already accepted mail cannot be recalled. Each marketing email includes an email-only unsubscribe link. ACCEPTED means mail-transport acceptance, not inbox delivery, opens or clicks. UNKNOWN requires provider review before another attempt; it is not automatically resent.",
        ],
        links: [{ label: "Open Email marketing", href: "/email-marketing" }, { label: "Review segments", href: "/segments" }],
      },
      {
        id: "instagram-dm-chatbots", title: "Build an Instagram DM chatbot",
        summary: "Create an inactive visual draft or bind a published AI agent to an Instagram account without confusing it with Comment to DM.",
        keywords: "instagram dm chatbot direct message visual flow ai replies binding reply channels new draft all workspace 24 hour keyword human handoff",
        level: "advanced", tutorial: true,
        steps: [
          "Connect Instagram messages first: open Connected channels and choose Connect Instagram inbox now. Then open Instagram chatbots. A Facebook or Instagram Social Publishing connection does not create this DM account binding. Instagram access, visual-chatbot access and AI-agent access are checked separately. Business Admins can create and open visual drafts; Team Leads can use permitted AI paths without gaining the visual editor.",
          "In Visual chatbots, the default Instagram chatbots & new drafts view shows Instagram assignments and prepared unassigned drafts. Choose All workspace chatbots to reuse an existing WhatsApp or other-channel flow. Opening a flow never connects an account or changes its existing channels.",
          "Choose New Instagram chatbot, enter its name, trigger and first reply, then explicitly Create draft. The new flow is inactive, unpublished and has no channels assigned. Open the new draft in the visual editor, test it without sending, and separately publish and activate a reviewed version.",
          "Open Reply channels on the selected published visual chatbot and explicitly choose the intended Instagram account. Review its other saved channels before saving. For AI replies, select an existing published active AI agent, review its own provider and knowledge setup, then save the account binding; a draft AI agent cannot enable replies.",
          "Use an authorized test account to send a fresh DM and verify the selected bot, human handoff and real reply separately. Instagram supports text, limited reply choices and images within a valid 24-hour window. WhatsApp templates, forms and catalogs stay on WhatsApp. Comment-triggered replies belong to Comment to DM; archived legacy DM rules do not run the new DM chatbot.",
        ],
        links: [{ label: "Open Instagram chatbots", href: "/instagram/chatbots" }, { label: "Open Comment to DM", href: "/instagram" }, { label: "Manage AI agents", href: "/ai-agents" }, { label: "Review AI providers", href: "/ai-providers" }],
      },
      {
        id: "social-publishing", title: "Create and schedule a social post",
        summary: "Choose supported media for each connected account and distinguish drafts, schedules and provider results.",
        keywords: "social publishing linkedin facebook instagram youtube photo image video reel text title caption schedule calendar draft telegram",
        level: "beginner", tutorial: true,
        steps: [
          "Open Social Publishing with Social management permission and the workspace Social Publishing product. For Facebook or Instagram, choose Connect now, authorize at Meta and explicitly select the intended Facebook Page or Page-linked professional Instagram account. Nothing is saved until you select an eligible asset. A connected account still needs current provider grants and eligible media at dispatch.",
          "Choose Create new post and select the intended targets. Facebook supports text, a photo or video; Instagram supports a JPEG image or MP4 Reel; LinkedIn member posts support text, one image or one MP4. The composer offers the supported formats for the selected accounts instead of treating every network as identical.",
          "Enter the title and caption fields offered for that destination and upload the required media. YouTube uses its video composer with title, description, visibility, audience and category. Review the destination preview and the installation’s 16 MB video upload limit.",
          "Save a draft without publishing, choose an explicit schedule, or review and publish now. The calendar and saved-post list retain the post’s status. Switching targets does not establish a new provider connection or authorize comment and live-chat automation.",
          "Inspect each target’s provider result. Upload processing and acceptance are separate from a visible live post. Resolve an unavailable or expired connection before dispatch; review uncertain publication on the destination before retrying. This publisher does not provide LinkedIn automated DMs, X/TikTok publishing or Telegram post scheduling.",
        ],
        links: [{ label: "Open Social Publishing", href: "/social" }, { label: "Open YouTube workspace", href: "/youtube" }, { label: "Open comment replies", href: "/social/comment-replies" }, { label: "Review Meta setup boundaries", href: "/docs#meta-connections" }],
      },
      {
        id: "youtube-publishing", title: "Publish or schedule YouTube videos and Shorts",
        summary: "Use an owned channel and the existing video composer; YouTube determines Shorts eligibility.",
        keywords: "youtube publishing video shorts upload title description visibility audience category mp4 16 mb schedule oauth",
        level: "beginner", tutorial: true,
        steps: [
          "Open YouTube → Videos & Shorts with Social management permission and Social Publishing access. The operator must configure the separate YouTube OAuth client and Data API before Connect YouTube channel is available. Complete Google consent for the exact channel you intend to use. When the OAuth app is External Testing, use an allowed test user; a configured client is not Google verification or channel consent.",
          "Choose Open video publishing. In the Social Publishing composer, confirm the YouTube account and upload an MP4 within this installation’s 16 MB limit. Enter the title, description, visibility, audience and category, then review the preview.",
          "Save a draft, schedule for later or explicitly publish after reviewing the destination. The saved post and per-target result let you follow processing. Scheduling still needs valid channel credentials when the job runs.",
          "Verify the uploaded video on the intended channel. Shorts use the same video upload; YouTube determines eligibility from the uploaded content. There is no separate Shorts upload endpoint or guaranteed Shorts classification, and upload authorization does not enable comment or live-chat replies.",
        ],
        links: [{ label: "Open Videos & Shorts", href: "/youtube?tab=publishing" }, { label: "Open video composer", href: "/social?platform=YOUTUBE#social-composer" }],
      },
      {
        id: "youtube-comment-replies", title: "Set up YouTube public comment replies",
        summary: "Preview approved keyword replies, explicitly enable an owned channel and review attempts without automatic uncertain retries.",
        keywords: "youtube comment chatbot public reply keyword exact contains video shorts authorization force ssl consent cap pause unknown handoff",
        level: "advanced", tutorial: true,
        steps: [
          "Open YouTube → Comment chatbot or Social comment replies. Comment automation is off by default on the installation. The platform operator must enable it; your workspace still needs Social management permission and Social Publishing access.",
          "Select the connected YouTube channel and authorize comment access for that same channel when requested. Upload-only OAuth is insufficient. Choose the intended owned video IDs or all own videos and review the daily cap.",
          "Create an Exact or Contains keyword rule with approved reply text. Preview matching without sending checks the draft rule only. Save the rule, review public-post consent and explicitly enable the channel’s automation settings; connecting an account never enables replies.",
          "Use an authorized new comment on a selected owned video to verify the actual public reply. These keyword replies are not YouTube DMs or AI-generated answers. Matching preview, saved enabled status and provider delivery are separate results.",
          "Review attempts and pause settings when needed. UNKNOWN requires checking the native comment before another action; Mark handled does not send or retry. Comment data is retained for thirty days. Live-stream messages use the separate Live chat chatbot workflow.",
        ],
        links: [{ label: "Open YouTube comments", href: "/social/comment-replies" }, { label: "Review YouTube workspace", href: "/youtube?tab=comments" }],
      },
      {
        id: "youtube-live-chat", title: "Set up a YouTube live-chat chatbot",
        summary: "Save approved keyword replies for one owned active broadcast with explicit authorization, consent and enablement.",
        keywords: "youtube live stream chat chatbot broadcast keyword public reply video id two minutes 120 seconds ten seconds cap unknown handoff",
        level: "advanced", tutorial: true,
        steps: [
          "Open YouTube → Live chat chatbot with Social management permission and Social Publishing access. Live-chat automation is off by default on the installation. The operator must enable it and configure YouTube sign-in before authorizing the exact saved channel for live chat.",
          "Choose a saved channel and New disabled setup. Enter the owned video’s ID, then add enabled Exact or Contains keyword rules and approved public reply text up to 200 characters. This workflow does not create a stream, start a broadcast or switch to a different broadcast automatically.",
          "Use the matching preview without sending. Review the daily attempt limit and public-post consent. Explicitly enable automatic live-chat replies and Save live-chat settings only after an owned active broadcast is ready. Ended and made-for-kids broadcasts cannot be enabled.",
          "Verify a fresh text message after enablement in the selected active broadcast. Replies expire after two minutes, skip the channel’s own messages and are paced at least ten seconds apart across the channel. These are public approved-text replies, not generative AI, DMs or a reply to old chat history.",
          "Use Stop live replies when needed and inspect Recent live-chat attempts. UNKNOWN needs native-chat review; Mark handled without resend never posts another reply. Live-chat data is removed after thirty days. A saved setup or successful preview does not verify a real live-chat send.",
        ],
        links: [{ label: "Open Live chat chatbot", href: "/youtube?tab=live" }, { label: "Open YouTube workspace", href: "/youtube" }],
      },
    ],
  },
  {
    id: "everyday-tasks",
    title: "Everyday tasks",
    description: "Short guides with a film for agents, bookings, reports, reminders and support.",
    guides: LESSON_GUIDES.filter(({ id }) => !PARTNER_GUIDE_IDS.some((partnerId) => partnerId === id)),
  },
  {
    id: "partners",
    title: "Partners and white label",
    description: "Add customers, set your prices, answer tickets and use your own brand and domain.",
    guides: LESSON_GUIDES.filter(({ id }) => PARTNER_GUIDE_IDS.some((partnerId) => partnerId === id)),
  },
  {
    id: "developer-api",
    title: "Developer API",
    description: "Authenticate a workspace integration, inspect endpoints and connect webhooks.",
    guides: [api],
  },
] satisfies readonly { id: string; title: string; description: string; guides: readonly Guide[] }[];

export const LEARN_GUIDES: readonly Guide[] = LEARN_TOPICS.flatMap(({ guides }) => guides as readonly Guide[])
  .map((guide) => ({ ...guide, details: GUIDE_DETAILS[guide.id] ?? guide.details }));

export const LEARN_CATEGORIES = [
  { id: "getting-started", title: "Getting started", guideIds: ["first-conversation", "account", "security", "subscription", "support-ticket", "mobile"] },
  { id: "connect-number", title: "Connect your number", guideIds: ["meta-whatsapp-connect", "numbers"] },
  { id: "inbox-team", title: "Inbox & team", guideIds: ["team", "first-conversation", "support-agent", "quick-replies", "bookings", "connected-channels", "whatsapp-calling"] },
  { id: "contacts-audience", title: "Contacts & audience", guideIds: ["contacts-and-audience", "contact-groups", "lead-sources"] },
  { id: "templates", title: "Templates", guideIds: ["templates"] },
  { id: "campaigns-analytics", title: "Campaigns & analytics", guideIds: ["campaigns", "safe-sending", "drip-sequences", "reports"] },
  { id: "automation", title: "Automation & chatbot builder", guideIds: ["greetings-and-away", "chatbot-builder", "auto-reminders", "instagram-dm-chatbots", "comment-to-dm", "youtube-comment-replies", "youtube-live-chat"] },
  { id: "whatsapp-flows", title: "WhatsApp Flows", guideIds: ["whatsapp-forms"] },
  { id: "ai-knowledge", title: "AI & knowledge base", guideIds: ["knowledge-base", "ai-receptionist", "vani", "ai-apps", "ai-voice-preview"] },
  { id: "sales-pipeline", title: "Sales pipeline", guideIds: ["sales-pipeline"] },
  { id: "commerce-payments", title: "Commerce & payments", guideIds: ["commerce", "payment-links", "shopify-commerce"] },
  { id: "integrations", title: "Integrations", guideIds: ["integrations", "shopify-commerce", "connected-channels", "comment-to-dm"] },
  { id: "growth-tools", title: "Growth tools", guideIds: ["growth-tools"] },
  { id: "marketing-channels", title: "SMS, email & social publishing", guideIds: ["sms-marketing", "email-marketing", "social-publishing"] },
  { id: "youtube", title: "YouTube", guideIds: ["youtube-publishing", "youtube-comment-replies", "youtube-live-chat"] },
  { id: "partners", title: "Partners & white label", guideIds: PARTNER_GUIDE_IDS },
  { id: "developer-api", title: "Developer API", guideIds: ["api"] },
] as const;
