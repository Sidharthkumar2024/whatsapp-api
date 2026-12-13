import { LEGAL_OPERATOR, PRODUCT_NAME } from "./brand";

export const PUBLIC_POLICY_LINKS = [
  ["Privacy policy", "/privacy-policy"],
  ["Terms & conditions", "/terms-and-conditions"],
  ["Refund & cancellation", "/refund-cancellation"],
  ["Data deletion", "/data-deletion"],
] as const;

const updated = "Last updated: 10 December 2026";
const contact = [
  "Registered office",
  "NEXADLY TECHNOLOGIES PRIVATE LIMITED",
  "D-13 KHNO.62/10/1, Nangli Vihar, Nangloi, New Delhi, West Delhi - 110041, Delhi, India",
  "Contact: hello@nexadly.com. You can also open Support in your signed-in Nexa Flow account.",
].join("\n");

export const PUBLIC_POLICIES = {
  privacy: {
    slug: "privacy-policy",
    title: "Privacy Policy",
    excerpt: "How Nexa Flow handles business-account, messaging, connected-platform and support data.",
    body: [
      updated,
      `1. Who this notice covers\n${PRODUCT_NAME} is operated by ${LEGAL_OPERATOR}. This notice covers the Nexa Flow website, customer and partner accounts, agent tools and mobile app. It does not replace the separate privacy notices of a business using Nexa Flow to communicate with its customers.`,
      "2. Information we process\nAccount and support information can include your name, business name, email, phone number, role, account settings and support correspondence. Business workspaces can contain contacts, consent records, labels, messages, attachments, comments, templates, scheduled content, orders, booking information and workflow history. Billing records include plan, invoice, transaction and payment-status references. Technical records include sign-in, device/browser, request, security and diagnostic information needed to operate the service.",
      "3. Connected Meta accounts\nWhen an authorized operator connects WhatsApp, Facebook or Instagram, we process the account and asset identifiers, permitted profile or Page information, access credentials, messages, comments, media, templates, published content, delivery events and metrics needed for the selected features and granted permissions. We use that data to connect the selected assets, route customer conversations, send authorized messages, publish authorized content and show operational results. A permission or saved account does not make every integration feature available.",
      "4. Why data is used\nWe process information to create and secure accounts, provide the business workflows you choose, manage billing and support, investigate failures or misuse, and meet applicable recordkeeping obligations. Workspace operators are responsible for having the authority and consent needed to upload contacts, use content, send marketing and connect third-party accounts. Recipients should contact the business that sent a message about that business's own use of their information.",
      "5. Access and service providers\nWorkspace access follows account roles, assignments and configured permissions. Authorized Nexadly personnel may access information needed for support, security and administration. Infrastructure, communications, payment and other connected providers process the information necessary for their service. Enabled AI features may send relevant messages, instructions or knowledge content to the AI provider selected for that workspace. Store, advertising and other optional integrations receive data needed for the workflow you enable. Provider privacy notices govern their separate processing and may describe processing in other locations.",
      "6. Meta billing\nFor a verified direct Meta WhatsApp connection, the customer adds its payment method in WhatsApp Manager and pays Meta directly. Nexa Flow software subscriptions and separately disclosed charges are distinct. This setup does not use a shared Nexadly credit line for the customer's Meta bill.",
      "7. Security and retention\nWe use account permissions, tenant scoping and encrypted storage for saved provider secrets as part of our safeguards. No service can guarantee complete security. We retain information as needed for the active service and the purposes described here. A verified deletion request may require separate handling of billing, security, audit, dispute or legally required records. Retained records remain limited to those purposes; deletion and retention questions can be raised through Support.",
      "8. Your choices and requests\nAsk your workspace administrator or contact us to request access, correction, export or deletion of information connected to your account. We may verify the requester's identity and authority before acting on a shared business workspace. Our Data Deletion page explains the request process and how removing Meta access differs from deleting stored Nexa Flow data. You can also manage a connected app's access in the relevant provider's settings.",
      "9. Website and device storage\nThe website and app use browser or device storage for sign-in, preferences and supported local drafts or app functions. Clearing device storage does not delete server-side account records. Browser notification and device permissions can be changed in your browser or device settings.",
      `10. Contact and updates\n${contact} Updates to this notice are published on this page with the date above.`,
    ].join("\n\n"),
  },
  terms: {
    slug: "terms-and-conditions",
    title: "Terms & Conditions",
    excerpt: "Account responsibilities, connected-provider requirements and commercial information for Nexa Flow.",
    body: [
      updated,
      `1. The service\n${LEGAL_OPERATOR} operates ${PRODUCT_NAME}, a business messaging and customer-automation service. These terms concern Nexa Flow accounts and features. Corporate development projects and other Nexadly products have separate agreements and are not purchased or cancelled through this page.`,
      "2. Account authority and access\nUse an account only if you are authorized to act for the relevant business. Keep account details current, protect sign-in credentials and API keys, and assign team access according to each person's duties. You remain responsible for activity that you authorize, content you supply, and the consent and permissions needed to process customer information.",
      "3. Acceptable use\nUse the service lawfully and follow the rules of each connected platform. Do not send unsolicited or prohibited messages, disregard opt-outs, impersonate others, use assets without permission, or attempt to access another workspace's data. Review automated replies, audiences, schedules and published content before enabling them. AI output may be inaccurate and requires appropriate human oversight.",
      "4. Connected platforms and availability\nFeatures depend on your plan, role, configuration, connected accounts and provider approval. Meta controls WhatsApp account eligibility, template review, messaging policies and access permissions. Other providers control their own accounts and delivery systems. A connected account, submitted application or saved setting is not a guarantee of approval, uninterrupted availability, delivery, advertising results or a particular business outcome.",
      "5. Plans, orders and separate charges\nReview the plan, price, billing period, tax information, limits and any add-ons shown for your order before paying. Changes to a plan or paid service follow the applicable order and the authorized Billing or Support process. For verified direct Meta WhatsApp connections, customers pay Meta using their own payment method; Nexa Flow software fees are separate. Advertising, AI, communications and other provider charges may also be separate where those services are enabled.",
      "6. Cancellation and billing questions\nUse Billing or Support, or email us with your account and order reference, to ask about renewal, cancellation or a disputed charge. A cancellation or deletion request does not itself confirm a refund or cancel a separately managed provider service. Read the Refund & Cancellation page and the terms applicable to your order. Applicable statutory rights are not excluded by these terms.",
      "7. Content and personal information\nYou retain responsibility for the content and customer data you provide and the rights needed to use it. Nexa Flow processes it to provide and secure the selected service, as described in the Privacy Policy. Before requesting deletion of a shared workspace, confirm your authority and arrange any exports you require. Disconnecting a provider may leave separately stored history subject to a verified deletion request.",
      "8. Service restrictions and support\nAccess may be restricted where required by account permissions, a plan limit, security concerns, misuse or a provider restriction. Contact Support if you believe access or a charge is incorrect. We will identify available next steps for your account; these terms do not promise a fixed resolution time or provider decision.",
      `9. Contact and updates\n${contact} Changes to these terms are published on this page. Any specific written order or agreement should be read alongside the information shown here.`,
    ].join("\n\n"),
  },
  refunds: {
    slug: "refund-cancellation",
    title: "Refund & Cancellation",
    excerpt: "How to request cancellation or a review of a Nexa Flow software charge, separately from provider billing.",
    body: [
      updated,
      `1. Scope\nThis page explains how to raise a cancellation, duplicate-payment or refund enquiry about ${PRODUCT_NAME} software supplied by ${LEGAL_OPERATOR}. It does not establish the refund terms of Meta or another service provider, or change a separate corporate project agreement.`,
      "2. Requesting cancellation\nOpen Support from your account or email hello@nexadly.com. Include your business-account email, the plan or service, the order or invoice reference, and whether you want to stop a future renewal or query a charge already made. Ask for confirmation of the effective cancellation date and any remaining service access. Do not assume that removing an app, disconnecting a number or deleting local data cancels a paid subscription.",
      "3. Requesting a payment review\nIf you believe a payment is duplicated, incorrect or related to an unavailable purchased service, provide the payment reference, date, amount and a brief explanation. We may ask the authorized account owner for information needed to match the payment and investigate the request. Do not email passwords, card details, access tokens or one-time codes.",
      "4. Eligibility and confirmation\nRefund eligibility depends on the applicable plan or order terms, the facts of the transaction and any rights that apply by law. This page does not add a universal refund window, automatic pro-rata entitlement or blanket non-refundable rule. A request is not a refund approval. Where a refund is approved, its amount, payment route and expected processing information will be confirmed through the account or support correspondence.",
      "5. Provider charges are separate\nWith direct Meta billing, WhatsApp charges are paid by the customer to Meta. Meta, advertising, AI, payment and other provider charges follow the relevant provider's arrangements. Cancelling Nexa Flow does not automatically cancel those provider services or reverse their charges. Contact the relevant provider about a payment that it collected.",
      `6. Contact\n${contact} Keep your order and support references when following up.`,
    ].join("\n\n"),
  },
  deletion: {
    slug: "data-deletion",
    title: "Data Deletion Instructions",
    excerpt: "Request deletion of Nexa Flow account or connected Meta data, and understand what disconnecting an integration changes.",
    body: [
      updated,
      `1. Request deletion from Nexa Flow\nEmail hello@nexadly.com with the subject “Nexa Flow data deletion request”, or open Support in your signed-in account. These instructions apply to ${PRODUCT_NAME}, operated by ${LEGAL_OPERATOR}.`,
      "2. Identify the data and your authority\nInclude the account email and business/workspace name, whether the request concerns the whole account or particular data, and the connected WhatsApp, Facebook Page or Instagram account if relevant. If you are a recipient of a business's messages, identify that business and the phone number or account involved so the request can be directed to the appropriate workspace owner. Do not send passwords, access tokens, one-time codes, full payment-card details or unnecessary identity documents.",
      "3. Verification and handling\nWe may verify the requester's identity and authority before changing a shared business workspace. After an authorized request is verified, we process deletion of the information within scope and communicate the outcome or applicable retention limitations through Support or email. Ask in the same conversation for an update or confirmation. Billing, security, audit, dispute or legally required records may need to be retained for their applicable purpose; we can explain relevant limitations for your request. This page does not claim that submitting an email instantly or automatically erases all data.",
      "4. Remove or revoke Meta access\nYou can review or remove Nexa Flow's access in the relevant Facebook/Meta Business Integrations or Apps and Websites settings, or the connected provider's account settings. An authorized workspace operator can also disconnect supported integrations within Nexa Flow. Removing access and requesting deletion of information already stored in Nexa Flow are separate actions. Request deletion through the process above if you also want stored account, message or publishing information reviewed for removal.",
      "5. Other copies and services\nNexa Flow cannot erase messages from a recipient's device, data held independently by Meta or another provider, or exports and downloads controlled by your business. Send separate requests to those parties where needed. Clearing local app storage or uninstalling the app does not delete server-side records or cancel paid services.",
      `6. Questions\n${contact} Our Privacy Policy describes the categories of information and the purposes for which they are processed.`,
    ].join("\n\n"),
  },
} as const;
