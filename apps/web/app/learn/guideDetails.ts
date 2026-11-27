export type LearnGuideDetails = {
  goal?: string;
  prerequisites?: readonly string[];
  roles?: readonly string[];
  stepTitles?: readonly string[];
  checks?: readonly string[];
  troubleshooting?: readonly { issue: string; resolution: string }[];
  relatedGuideIds?: readonly string[];
  availability?: { title: string; description: string };
  visuals?: readonly { afterStep: number; src: string; width: number; height: number; alt: string; caption: string }[];
};

/** Product-specific guidance. Changes to a feature should update its guide here. */
export const GUIDE_DETAILS: Readonly<Record<string, LearnGuideDetails>> = {
  "connected-channels": {
    goal: "Choose the right connected channel and confirm a controlled conversation without granting unintended number or team access.",
    prerequisites: ["An active business account and permission to configure the intended channel.", "Provider account access and an authorized test contact."], roles: ["Business administrator", "Authorized Inbox operator"],
    stepTitles: ["Review the saved connections", "Complete provider setup", "Open the intended conversation", "Check team access", "Verify a controlled reply"],
    checks: ["Confirm the channel, receiving number and conversation belong to the intended business account.", "Check an incoming message, manual reply and provider delivery outcome separately."],
    availability: { title: "Channel configuration and provider access required", description: "The shared Inbox supports connected WhatsApp, Instagram, Messenger and website conversations. Email campaigns and SMS remain separate modules. Connection status does not establish provider permission or live delivery." },
    troubleshooting: [{ issue: "A teammate cannot see the conversation", resolution: "Review role, assignment and receiving-number permissions. Connecting a channel does not expand an Agent’s access." }], relatedGuideIds: ["first-conversation", "team", "numbers", "comment-to-dm"],
  },
  "shopify-commerce": {
    prerequisites: ["Business Admin access with Integrations enabled, an authorized Shopify store and the required provider scopes.", "A public HTTPS callback for webhook setup, Commerce access for catalog import, and approved templates plus WhatsApp opt-in for later messaging."], roles: ["Business administrator"],
    stepTitles: ["Connect and select the store", "Review webhook readiness", "Set up supported subscriptions", "Import one catalog page", "Prepare automation drafts", "Verify real store events and delivery"],
    checks: ["Every subscription result is reviewed, including partial or unavailable outcomes.", "Catalog import targets the selected catalog and preserves unrelated products.", "A real signed event, chosen automation and actual provider delivery are verified independently."],
    availability: { title: "Store configuration and live acceptance required", description: "Webhook setup and catalog import are explicit actions. Neither activates messaging, publishes products to Meta, verifies Shopify protected-data approval or proves actual WhatsApp delivery. COD-to-prepaid conversion and product upsells are not provided by the hub." },
    troubleshooting: [{ issue: "Setup or import is unavailable", resolution: "Review the saved connection, HTTPS callback and granted scopes. Reconnect when requested, then refresh readiness. An unsupported store currency stops import before catalog writes." }, { issue: "Only some webhook topics were registered", resolution: "Read each topic’s error, resolve access or throttling and refresh before explicitly retrying. Existing matching subscriptions are retained." }],
    relatedGuideIds: ["integrations", "commerce", "chatbot-builder", "campaigns", "contacts-and-audience"],
  },
  "comment-to-dm": {
    prerequisites: ["Permission to manage Instagram/Facebook automation and a connected account with provider access.", "A controlled post for real-provider testing and an active same-account WhatsApp number if a continuation link is used."], roles: ["Business administrator", "Authorized automation manager"],
    stepTitles: ["Connect the intended account", "Choose platforms and posts", "Choose keyword or intent matching", "Write replies and the optional WhatsApp link", "Review the sandbox and enabled state", "Check rule results and real delivery"],
    checks: ["A rule targets the intended platform, posts and active destination number.", "Keyword precedence, AI limits and the saved enabled state are understood before using real comments.", "Keyword sandbox results, AI classification and provider reply delivery are checked separately."],
    availability: { title: "Provider permissions and configured AI required", description: "AI intent is for Comment triggers and uses the configured customer own-key chain or available metered platform fallback. The keyword sandbox does not invoke AI. A WhatsApp continuation does not automatically start a chatbot, and provider delivery requires an authorized live test." },
    troubleshooting: [{ issue: "The keyword test does not check an intent rule", resolution: "That sandbox only tests deterministic matching. Review AI settings and usage limits separately, then verify intent with an eligible controlled inbound comment." }, { issue: "A destination number is unavailable", resolution: "Choose an active WhatsApp number owned by the same business account. Dispatch rechecks ownership and status." }],
    relatedGuideIds: ["connected-channels", "chatbot-builder", "knowledge-base", "numbers"],
  },
  "first-conversation": {
    goal: "Receive a message on your connected number, send a reply and check the result on your test phone.",
    prerequisites: ["A workspace you can administer.", "A WhatsApp number you are authorized to connect and a separate test phone."],
    roles: ["Business administrator"],
    stepTitles: ["Finish your workspace details", "Connect the WhatsApp number", "Open the test conversation", "Confirm the reply arrived"],
    checks: ["The correct receiving number appears in Inbox.", "Your reply appears on the test phone. A success message in the panel alone is not a delivery check."],
    troubleshooting: [{ issue: "No message appears in Inbox", resolution: "Check the selected Inbox number, the number’s Connection tab and its webhook status. Send a fresh test message after fixing the connection." }, { issue: "A free-form reply is unavailable", resolution: "Check the conversation’s reply window. Use an approved template when the window is closed." }],
    relatedGuideIds: ["numbers", "team", "campaigns"],
  },
  account: {
    prerequisites: ["The email address used for your workspace or team invitation.", "Access to that mailbox for verification and reset links."], roles: ["All workspace members"],
    stepTitles: ["Choose the right account", "Recover access or manage security", "Ask your administrator when access is restricted"],
    checks: ["You can sign in to the intended workspace.", "You have saved recovery codes securely if you enabled an authenticator."],
    troubleshooting: [{ issue: "The verification or reset email is missing", resolution: "Check spam and confirm the mailbox address. Use the resend option when available; ask Support if delivery keeps failing." }], relatedGuideIds: ["team", "mobile"],
  },
  subscription: {
    prerequisites: ["Business administrator access to Billing.", "The name of the workspace and plan you want to review."], roles: ["Business administrator"],
    stepTitles: ["Review software Billing", "Check your connected-number allowance", "Review Meta messaging payments separately"],
    checks: ["Check the plan status and period end date.", "For a paid purchase, confirm the server-reported payment result and find the issued invoice."],
    troubleshooting: [{ issue: "No online purchase option is shown", resolution: "Your workspace may use partner-managed billing or an offer that needs review. Use Partner payment options when shown, or contact Support." }], relatedGuideIds: ["numbers", "account"],
  },
  team: {
    prerequisites: ["Business administrator access for invitations.", "The email address and number access each team member needs."], roles: ["Business administrator", "Team lead", "Agent"],
    stepTitles: ["Invite the right role", "Understand conversation visibility", "Review access when a chat is missing"],
    checks: ["The invited member can sign in.", "Their visible numbers and conversations match the access you assigned."],
    troubleshooting: [{ issue: "An agent cannot see a customer chat", resolution: "Review both conversation assignment and the agent’s WhatsApp number access. A team invitation does not grant access to every number." }], relatedGuideIds: ["first-conversation", "account", "whatsapp-calling"],
  },
  numbers: {
    prerequisites: ["Business administrator access with WhatsApp configuration permission.", "Access to the Meta business and phone number you are connecting."], roles: ["Business administrator"],
    stepTitles: ["Connect with Meta", "Open number details", "Verify a controlled conversation"],
    checks: ["Confirm the selected business account and phone number.", "Check the number’s live health and verify a send and incoming reply separately."],
    troubleshooting: [{ issue: "Health cannot be checked", resolution: "Open Connection to review credentials and webhook status. Reconnect the saved number when necessary, then run another health check." }], relatedGuideIds: ["first-conversation", "whatsapp-calling", "subscription"],
  },
  mobile: {
    prerequisites: ["A workspace account and a supported browser on your phone."], roles: ["All workspace members"],
    stepTitles: ["Open your mobile Inbox", "Check native build availability", "Allow device notifications"],
    checks: ["Sign in to the same workspace and confirm the expected conversations.", "Check a controlled notification after granting device permission."], relatedGuideIds: ["account", "team"],
  },
  "contacts-and-audience": {
    prerequisites: ["Permission to manage contacts and campaigns.", "A contact file and a recorded basis for WhatsApp opt-in."], roles: ["Authorized campaign operator"],
    stepTitles: ["Prepare your contact records", "Review the audience and consent"],
    checks: ["Review the import preview and mapped phone column.", "Confirm that the final audience contains only intended, opted-in recipients."], relatedGuideIds: ["campaigns", "first-conversation"],
  },
  "greetings-and-away": {
    prerequisites: ["Permission to manage automation.", "Your workspace’s opening hours and time zone."], roles: ["Business administrator", "Authorized automation manager"],
    stepTitles: ["Set your business hours", "Create a welcome reply", "Test the away reply"],
    checks: ["Test a first message and an after-hours message from an authorized contact.", "Check the reply frequency so repeated messages behave as intended."], relatedGuideIds: ["chatbot-builder", "first-conversation"],
  },
  campaigns: {
    prerequisites: ["Permission to manage and send campaigns.", "A connected sending number, an approved Meta template and an opted-in audience."], roles: ["Authorized campaign operator"],
    stepTitles: ["Prepare an approved template", "Build the campaign draft", "Review, test and inspect delivery"],
    checks: ["Review the exact sending number, recipients, template values and schedule.", "Inspect delivery and failure results for the test audience before a larger send."],
    troubleshooting: [{ issue: "The template is not selectable", resolution: "Confirm its approval status on the connected Meta account and sync templates. A saved draft is not an approved template." }], relatedGuideIds: ["contacts-and-audience", "numbers", "chatbot-builder"],
  },
  "chatbot-builder": {
    prerequisites: ["Permission to edit and publish flows.", "A clear trigger and an authorized test conversation for later live checks."], roles: ["Authorized automation manager"],
    stepTitles: ["Choose the trigger", "Connect every branch", "Test, publish and activate"],
    checks: ["The simulator reaches the intended branch and response.", "Confirm the published version and active state separately from the saved draft."],
    troubleshooting: [{ issue: "A saved chatbot does not run", resolution: "Check that it is published and active, that the trigger matches, and that automation is not paused for the conversation." }], relatedGuideIds: ["greetings-and-away", "integrations", "whatsapp-forms"],
  },
  "whatsapp-forms": {
    prerequisites: ["Permission to manage WhatsApp forms.", "A connected Meta account for publishing and an authorized recipient for testing."], roles: ["Authorized form manager"],
    stepTitles: ["Design and preview the screens", "Publish the form", "Submit and review a test response"],
    checks: ["Required fields and screen navigation work in preview.", "The test response appears in the form’s responses."], relatedGuideIds: ["chatbot-builder", "first-conversation"],
  },
  "knowledge-base": { prerequisites: ["Permission to manage knowledge sources and AI agents.", "Source documents you are authorized to use."], roles: ["Authorized AI manager"], stepTitles: ["Review the source material", "Test the agent’s answers"], checks: ["Test an answer that is in the sources and one that is missing.", "Check the agent’s human handoff behavior before enabling automatic replies."], relatedGuideIds: ["chatbot-builder"] },
  "sales-pipeline": { prerequisites: ["Access to the intended sales pipeline."], roles: ["Authorized sales operator"], stepTitles: ["Choose the pipeline", "Update a deal’s progress"], checks: ["Reopen the deal and confirm its saved stage and owner."], relatedGuideIds: ["first-conversation", "integrations"] },
  commerce: { prerequisites: ["Commerce access and orders or a catalog available in the workspace."], roles: ["Authorized commerce operator"], stepTitles: ["Review your orders", "Choose the number’s catalog settings"], checks: ["Check the order belongs to the expected customer and integration.", "Keep catalog connection, product sync and number visibility checks separate."], relatedGuideIds: ["integrations", "chatbot-builder"] },
  integrations: { prerequisites: ["Permission to configure integrations.", "Access to the external store or system you are connecting."], roles: ["Business administrator", "Authorized integration manager"], stepTitles: ["Choose a connector", "Verify its account and test event"], checks: ["The connection shows the correct store or external account.", "Imported automation drafts are reviewed before publishing or activation."], relatedGuideIds: ["commerce", "chatbot-builder", "api"] },
  "growth-tools": { prerequisites: ["Access to the WhatsApp number customers should contact."], roles: ["Authorized workspace operator"], stepTitles: ["Choose your destination number", "Test the generated link"], checks: ["Scan the QR code on a separate device.", "Confirm the destination number and any prefilled message before sharing the link."], relatedGuideIds: ["numbers", "first-conversation"] },
  api: {
    prerequisites: ["Permission to manage Developer keys and webhooks.", "A secure place to store integration credentials."], roles: ["Authorized developer"],
    stepTitles: ["Read the API contract", "Create and verify a scoped key", "Configure webhook security and retries"],
    checks: ["The status endpoint succeeds with the intended key scope.", "Webhook delivery history shows the expected event and your endpoint verifies its signature."],
    troubleshooting: [{ issue: "The API returns 401 or 403", resolution: "Check key validity, expiry, permissions and WhatsApp number scope. Keep credentials out of screenshots and Support messages." }], relatedGuideIds: ["integrations", "account"],
  },
  "ai-voice-preview": {
    roles: ["Business administrator"],
    prerequisites: ["Voice Preview access for your workspace, Sarvam configured by the platform administrator and an active workspace AI provider.", "A browser with microphone permission on the secure Nexa Flow site."],
    availability: { title: "Browser preview with workspace access", description: "Voice Preview tests one spoken exchange. Live AI calls and recording are currently unavailable." },
    stepTitles: ["Connect an AI provider", "Choose a saved assistant", "Record and send a sample", "Listen to the reply"],
    checks: ["The transcript matches your sample, the reply follows the saved instructions and the audio plays.", "Use sample speech without customer information. Sarvam receives the clip and the selected AI provider receives its transcript."],
    troubleshooting: [
      { issue: "Voice Preview is unavailable", resolution: "Check the status in Test voice. Ask your platform administrator about workspace access and speech setup, then confirm your active text model and key in AI providers." },
      { issue: "The recording does not start", resolution: "Allow microphone access in the browser’s site controls and check your input device. Close and reopen the preview before trying again." },
    ],
    relatedGuideIds: ["knowledge-base", "whatsapp-calling"],
  },
  "whatsapp-calling": {
    goal: "Prepare a number’s calling hours, routing and panel preferences; then answer an authorized incoming call after activation and distinguish confirmed provider results from previews.",
    prerequisites: ["Calling activated by the platform administrator after Meta eligibility, signed calls-webhook subscription and audio transport checks. It is off by default.", "An eligible connected Meta number, the call-answer permission and access to its conversation and receiving number. Existing custom roles need the call-answer permission explicitly. Support sessions cannot receive or control calls.", "A supported HTTPS browser with microphone permission and working audio devices, or native Android 0.2.1 with Calling support. Only a Business Admin with WhatsApp configuration permission can change a number’s calling policy."],
    roles: ["Business administrator", "Team lead", "Agent"],
    availability: { title: "Browser and Android foreground preview: activation required", description: "Browser calling and the native Android 0.2.1 foreground preview require an administrator-controlled setting that is off by default. Live Meta call delivery and audio have not been verified for this release, and physical-device Android acceptance is still required. Keep the Android app open: background, locked-phone and killed-app calling are not supported. iPhone native calling and signing/distribution remain separate. Meta number settings and the no-audio demo do not activate the audio feature." },
    stepTitles: ["Confirm calling and device readiness", "Check the number’s Meta calling setting", "Set hours, time zone and local closed dates", "Choose a team and unavailable-call behavior", "Choose your own panel and browser ringtone", "Answer, mute and hang up", "Review the bounded call history", "Try the separate simulated controls"],
    checks: ["The intended number’s status is reported only after Meta answers. A settings check, deployed portal or APK alone does not verify live audio.", "Save requires an exact provider readback of the owned icon/hours settings and preservation of existing known settings and holiday overrides. A pending confirmation must not be treated as Saved.", "Test the selected time zone, local closed date and team/member routing with authorized test participants after activation. Ring my panel and browser sound are personal preferences, not permission grants.", "Confirm the receiving number, actual two-way audio, mute behavior and final provider outcome on the supported browser and native Android device. Local microphone shutdown is not proof of remote hangup.", "The demo and controlled screenshots are illustrative. They do not prove Meta approval, live call delivery, background ringing or native iPhone readiness."],
    troubleshooting: [
      { issue: "WhatsApp calls is not visible", resolution: "Check whether the platform feature is activated and your current role has the call-answer, chat-read and chat-reply permissions. Confirm assignment and receiving-number access. Support sessions cannot answer calls. On Android, install the native Calling-capable build and keep it open in the foreground." },
      { issue: "Calling status is unavailable", resolution: "Review the selected number’s Connection and health, then retry Check calling status. Meta may not support calling for every account or number. SIP-enabled transport is separate from browser answering. Share the number label, error and time with Support, without tokens or signalling data." },
      { issue: "A settings save is pending or differs at Meta", resolution: "Use Recheck at Meta. A timeout or unrelated concurrent change remains uncertain; existing and pending restrictions continue to limit answering. New saves stay disabled until the outcome is resolved. Retry pending settings is an explicit provider retry, not proof that the previous request failed. Ask Support if the state remains unclear." },
      { issue: "Business hours, time zones or holidays look different", resolution: "Business hours is a snapshot, so later workspace changes need another save. Overnight schedules cannot be copied silently; use supported same-day ranges. Local closed dates block Nexa Flow answering in the chosen time zone and do not promise a remote Meta closed-day setting. Existing Meta holiday-hour overrides are preserved. In Any time mode, Meta may omit inactive hours/time-zone details; the local time zone still applies to closed dates." },
      { issue: "My browser panel does not ring", resolution: "Check Ring my panel for that number and click Enable ringtone in this tab if you want sound. Browser autoplay permission is separate from microphone permission. Verify current routing, busy/offline status, assignment and number access. Unknown panel presence never proves that nobody is available." },
      { issue: "The microphone or caller audio is unavailable", resolution: "Review microphone permission and the chosen audio device. The microphone is muted while connecting. During a confirmed browser call, check Mute and use Play call audio if autoplay was blocked. On Android, leaving the foreground stops audio. A settings check or demo cannot verify the real audio path." },
      { issue: "End confirmation is pending or unconfirmed", resolution: "Local audio has stopped, but Meta has not confirmed termination. The server retries cleanup for a limited period and retains an unconfirmed outcome if confirmation is unavailable. Ask your administrator to review the provider state." },
      { issue: "Older calls or a full report are missing", resolution: "The browser list is limited to the latest 50 visible calls plus up to 10 of your ongoing calls. Current owned call verification is separate from that bounded list. Full date-range pagination, export and recording are not part of this preview." },
      { issue: "The demo answers but there is no sound", resolution: "That is expected. The demo changes UI states only and does not request microphone access or connect a call." },
      { issue: "An agent cannot find the number settings page", resolution: "Number configuration is for Business Admins. Agents and Team Leads use the incoming-call panel within their current chat and number permissions. They do not need access to change the number’s settings." },
    ],
    relatedGuideIds: ["numbers", "team", "first-conversation", "mobile", "greetings-and-away"],
    visuals: [
      { afterStep: 2, src: "/learn/calling-settings.png", width: 672, height: 218, alt: "Nexa Flow Calling settings with Check calling status, an illustrative Disabled status and Enable calling", caption: "Original Nexa Flow settings screen using controlled demo data. The displayed status is illustrative." },
      { afterStep: 3, src: "/learn/calling-policy-dark-demo.png", width: 896, height: 648, alt: "Nexa Flow Calling policy form in dark mode with call-button visibility, custom hours and Asia/Kolkata time zone", caption: "Controlled Nexa Flow test fixture showing the new policy form. Its Saved and Enabled labels use simulated Meta responses and are not evidence of live provider verification." },
      { afterStep: 8, src: "/learn/calling-demo.png", width: 672, height: 146, alt: "Nexa Flow Calling demo labelled as a simulated call with no audio or WhatsApp connection", caption: "The separate Calling demo in Nexa Flow. These controls are a simulation and do not answer a real customer call." },
    ],
  },
};
