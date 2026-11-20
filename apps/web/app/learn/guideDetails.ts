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
  "whatsapp-calling": {
    goal: "Prepare an eligible WhatsApp number, use the incoming browser call controls when your administrator activates them, and check the provider’s result separately from the demo.",
    prerequisites: ["Inbound browser calling activated by the platform administrator. It is off by default and requires verified Meta and audio transport configuration.", "An eligible connected Meta number, the call-answer permission and access to its conversation and receiving number. Existing custom roles need the call-answer permission explicitly.", "A supported HTTPS browser, microphone permission and working audio devices. Only a Business Admin with WhatsApp configuration permission can change the number’s Calling setting."],
    roles: ["Business administrator", "Team lead", "Agent"],
    availability: { title: "Inbound browser calling: activation required", description: "Incoming browser audio is implemented behind an administrator-controlled setting that is off by default. Live Meta call delivery and audio have not been verified for this release. The number settings and the no-audio Calling demo remain separate. This guide does not establish native Android or iPhone calling support." },
    stepTitles: ["Confirm browser calling is activated", "Check the number’s Meta calling setting", "Answer the intended incoming call", "Use audio controls and hang up", "Review the recorded call outcome", "Try the separate simulated controls"],
    checks: ["A number settings check shows Enabled or Disabled only after Meta answers successfully; this alone does not verify browser audio.", "For an authorized controlled call after activation, confirm the correct receiving number, microphone permission, server-confirmed Connected state and audio in both directions.", "Check the final provider result. Local microphone shutdown alone is not proof that Meta confirmed the end.", "The demo remains labelled as simulated and uses no audio or WhatsApp connection. Controlled UI examples are not proof of live Meta or native-device acceptance."],
    troubleshooting: [{ issue: "WhatsApp calls is not visible", resolution: "Ask your administrator whether inbound browser calling is activated and your role has the call-answer permission. Confirm access to the receiving number and conversation; Support sessions cannot answer calls. Use a supported browser on HTTPS." }, { issue: "Calling status is unavailable", resolution: "Review the number’s Connection and health, then retry Check calling status. Meta may not make calling settings available for every account or number. Share the error, number label and time with Support; do not share the access token or signalling details." }, { issue: "The microphone or caller audio is unavailable", resolution: "Review browser microphone permission and the chosen audio device. The microphone is muted while connecting. During a confirmed call, check Mute and use Play call audio if autoplay was blocked. A settings check or demo cannot verify the real audio path." }, { issue: "End confirmation is pending or unconfirmed", resolution: "Local audio has stopped, but Meta has not confirmed termination. The server retries cleanup for a limited period and keeps an unconfirmed outcome when confirmation is unavailable. Ask your administrator to review the provider state; do not treat this as a confirmed remote hangup." }, { issue: "The demo answers but there is no sound", resolution: "That is expected. The demo changes UI states only and does not request microphone access or connect a call." }, { issue: "An agent cannot find the number settings page", resolution: "Number details require a Business Admin. Agents and Team Leads use the activated incoming-call panel within their conversation and number permissions; they do not need access to change number settings." }],
    relatedGuideIds: ["numbers", "team", "first-conversation"],
    visuals: [
      { afterStep: 2, src: "/learn/calling-settings.png", width: 672, height: 218, alt: "Nexa Flow Calling settings with Check calling status, an illustrative Disabled status and Enable calling", caption: "Original Nexa Flow settings screen using controlled demo data. The displayed status is illustrative." },
      { afterStep: 6, src: "/learn/calling-demo.png", width: 672, height: 146, alt: "Nexa Flow Calling demo labelled as a simulated call with no audio or WhatsApp connection", caption: "The separate Calling demo in Nexa Flow. These controls are a simulation and do not answer a real customer call." },
    ],
  },
};
