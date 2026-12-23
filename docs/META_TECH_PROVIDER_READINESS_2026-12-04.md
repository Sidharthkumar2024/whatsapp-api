# Nexadly Meta Tech Provider preparation — 4 December 2026

**Deferred by the user's latest instruction:** Meta/OTP work is stopped while
the UI review continues. The confirmation-code screen remains the last observed
checkpoint. No resend, mailbox/settings change or further verification action
will follow from this UI continuation alone.

This is an official-document review and a bounded actual Safari observation for
**Nexadly Technologies Private Limited** and **Nexa Flow by Nexadly**. Root
subsequently observed the existing Nexadly Technologies portfolio's Security
Centre: it shows **Eligible for verification**, not a completed Business
Verification. Root opened the verification wizard, retained India and selected
Private company. The official MCA incorporation email and its original
one-page certificate were then found in the connected mailbox. After a visual
check of the PDF, root entered its exact legal name, CIN and registered address
under the user's existing Meta-setup authorization. The wizard is now at
Contact information, with the existing company website prefilled and the phone
blank. No PAN/TAN, document upload or phone was entered. No final
verification submission, approval, message, payment, new permission or credential
change occurred. The existing application source and local readiness API were
checked separately below. Academy work is deferred
by the user's latest instruction.

## Current requirement correction

Meta's current dedicated [Access Verification page](https://developers.facebook.com/documentation/development/release/access-verification)
states that **Access Verification is no longer required**; it labels the
remaining process description as legacy. This supersedes the mandatory
separate access-verification step in the older local `TECH_PROVIDER_READINESS.md`.
The generic Tech Providers page and one onboarding-limit paragraph still refer
to the older process. Do not turn those stale references into a new blocker or
promise that completing a retired form is necessary.

**Business Verification and App Review/Advanced Access remain required** for
the intended external-customer service. Meta's current
[Business Verification guide](https://developers.facebook.com/documentation/development/release/business-verification)
requires the app to be linked to the verified business; a business Admin must
complete verification in Business Manager. Testing with app-role users is a
different scope and does not prove other businesses can onboard.

## Preparation and execution sequence

1. Confirm the existing Meta app belongs to the correct Nexadly business
   portfolio and includes the WhatsApp use case. In its dashboard, open the
   WhatsApp use case's **Tech Provider onboarding** workflow. Match the legal
   business name, registered address, business contact phone, company email and
   website to the actual records. Meta may request supporting accepted
   documents and a method to confirm the representative's connection. A PAN,
   CIN or certificate alone does not establish that Meta has approved the
   business. [Official Tech Provider onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers).
2. Prepare the app's public icon, privacy policy and category, the real product
   reviewer path, and an explanation of each necessary permission. For core
   Cloud API customer messaging, request Advanced Access for
   `whatsapp_business_messaging` and `whatsapp_business_management`. Supply
   separate screen recordings: a message sent from the app and visibly
   received in WhatsApp, and template creation. Screenshots alone are not the
   required video evidence. Do not request unrelated Ads/catalog permissions
   merely because those modules exist. [WhatsApp App Review](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/app-review).
3. Use the current **v4 Facebook Login for Business Embedded Signup
   configuration**. Meta documents v2/v3 deprecation on 15 October 2026. Select
   the needed products, preserve the resulting Configuration ID, and request
   Advanced Access for the product-specific permissions. Adding Ads/CAPI is
   optional and creates its own permission scope. [v4 configuration](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/version-4).
4. Check the actual deployed HTTPS launch domain, OAuth/JavaScript SDK settings,
   approved redirect entries and signed webhook endpoint. Onboarding completion
   must reach the server: exchange the returned code, establish the exact
   customer's assets, register a standard Cloud API phone where applicable and
   subscribe the app. Meta also calls for the `account_update` subscription;
   accepting a popup alone does not complete backend onboarding.
   [Implementation](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation).
5. Run the approved customer's full onboarding, its payment setup, a controlled
   inbound message and an observed send/receipt test. Local compilation,
   fixture tests and an admin readiness badge cannot substitute for those
   account-specific outcomes. No such live action was performed in this review.

## Phone numbers: keep the purposes separate

| Place | Purpose | What it does not establish |
| --- | --- | --- |
| Nexadly business details / Business Verification | Company contact and confirmation of the representative's connection to that company; use the company-controlled details matching its evidence. | Entering this field does not automatically register it as a WhatsApp Cloud API sender. |
| Customer Embedded Signup phone addition/verification | The WhatsApp business number that the customer wants to connect. The default v4 flow verifies it first by a code delivered by SMS or phone call. | This is not a replacement for Nexadly's own business verification. |
| Developer-account verification, if Meta presents it | Verification of the individual developer account. | It is not customer sender provisioning or company approval. |

The first row follows [Tech Provider onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers);
the sender flow is specified by [the default Embedded Signup screens](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/default-flow).
The conditional developer-account distinction is documented in Meta's
[developer registration instructions](https://developers.facebook.com/docs/threat-exchange/getting-access).
The user has not supplied a new number in this research task, and no number
has been entered or reused across these purposes.

Meta's [Business Suite guidance](https://en-gb.facebook.com/business/learn/lessons/introduction-meta-business-suite)
shows that Business info permits updating a business phone number. It does not
establish that changing verified company details preserves verification without
another check. Use a durable company-controlled number now and inspect the
actual dashboard's consequences before changing it. Do not promise
unconditional verification continuity.

## Customer pays Meta directly — retained model

Use the **Tech Provider** path without a shared Nexadly credit line. Meta's
[Embedded Signup overview, Billing section](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview#billing)
states that Tech Provider/Tech Partner customers add their own payment method
to their Messaging account. Credit-line sharing belongs to Solution Partners.
Nexa Flow's software subscription is a separate commercial relationship.

Meta is evolving the asset model: the existing `waba_id` now denotes the
Messaging account while the phone/business identity belongs to a WhatsApp
account. Existing identifiers remain compatible, but grants and payment must
cover the correct assets. This is provider documentation, not evidence that a
particular Nexadly app/configuration has completed the transition. The overview
labels that account-model evolution as beta.

## Actual Nexadly form observation

The existing signed-in Safari Meta tab showed the **Nexadly Technologies**
portfolio in Security Centre, with the developer-app-permissions verification
use case and **Eligible for verification / Start verification**. Opening its
wizard displayed the expected business-details, connection-confirmation and
conditional document steps. India and Private company lead to **Add business
details**. That actual step asks for:

- Business Tax ID/Registration Number (the hint lists GSTIN, MSME UDYAM, PAN,
  CIN or LLPIN).
- Business name exactly as on accepted documents; its current prefilled value
  is the shorter portfolio name, **Nexadly Technologies**.
- Optional alternative/trade name.

That initial observation was followed by a certificate-backed entry: the exact
legal name **NEXADLY TECHNOLOGIES PRIVATE LIMITED**, its CIN and registered
address were entered, and the wizard advanced to Contact information. The
existing company website is prefilled. The phone is blank and Next is disabled;
the screen expressly requires a phone that can receive a confirmation code.
The form remains open at this step and a text-input request for the intended
company-controlled phone is pending. No verification code was requested or
entered and no final submission/approval is claimed. Identifier and address
values are deliberately omitted from this repository report; the unchanged
original certificate is kept privately outside the repository. Earlier voice
claims do not substitute for these observed steps.

## Account-specific evidence still needed

- Completion of the observed Business Verification workflow, starting with the
  intended active company phone. The legal name, CIN and registered address
  were matched to the original MCA certificate; Meta's acceptance of the
  business remains unconfirmed. Portfolio membership is visible, but app
  ownership and final approval were not established by this screen.
- The company-controlled business phone, website and confirmation channel;
  accepted supporting records only if Meta requests them.
- Actual app identity/use case, v4 Configuration ID, required Advanced Access
  status, public policy/app details and reviewer videos/login.
- Real deployed HTTPS domain/redirect and webhook settings; then an observed
  customer onboarding, customer payment readiness and signed inbound/send
  receipts.

These are evidence gaps to check, not a claim that each item is currently
missing. Phone/contact entry must not be confused with WhatsApp sender setup,
permission approval or completed Tech Provider status.

## Website address mismatch found before submission

Root independently read the [corporate homepage](https://nexadly.com/) and
confirmed it with an uncached live fetch returning HTTP 200. Its footer labels
a **Bangalore, Karnataka** address as **REGISTERED OFFICE**. The original
official incorporation certificate read from the MCA email instead records
the registered mailing address in **New Delhi, Delhi**. The exact certificate
street address and tax identifiers are not reproduced here.

This is a concrete consistency issue to resolve against the actual current
company records before a final verification submission; it does not by itself
establish which later registered-office changes, if any, exist. Do not overwrite
the certificate address with the website's address to make the forms agree.
The corporate website source/deployment was not changed in this WhatsApp
worktree task. A company phone and this registered-office discrepancy both
remain open; no approval or final submission is claimed.

## Subsequent authorized document upload

After the user explicitly requested the required document uploads, root
re-observed Safari rather than assuming the older contact step remained open.
The actual wizard had advanced to **Upload documents** and said no matching
record was found. Its legal-business-name category recommended **Certificate
of incorporation** and permitted JPG, PNG or PDF.

Root selected that exact category and uploaded the unchanged original MCA PDF
already visually checked above. Meta displayed the attached PDF filename with
a Remove file control and enabled Next. No separate PAN/TAN, unrelated bank
record, edited certificate or screenshot substitute was uploaded.

During the subsequent navigation the browser reported a concurrent user
change. Root refreshed the observed state: the current screen is **Enter
confirmation code**, addressed to the company's email. The code field is blank
and Next is disabled. This establishes the attachment and the current challenge,
not a completed verification submission or approval. A narrowly scoped check
of the connected Gmail mailbox found no matching new company-addressed Meta
email; the code must come from the company inbox/user. No resend was requested,
no code was entered and no final Next was pressed. The website/address
consistency issue remains separately recorded above.

## Nexa Flow fields and the local readiness observation

The existing Super Admin WhatsApp setup keeps platform **App ID, encrypted
App Secret, Embedded Signup Configuration ID and webhook verify token**. It
does not use a company contact number as a shared customer sender. Customer
WhatsApp Settings launches onboarding and offers registration using the
selected sender's Meta phone-number ID and six-digit two-step PIN. That PIN
is a separate secret from the SMS/voice ownership code and the business
verification contact.

Root used an ordinary local Super Admin login and read only the redacted
WhatsApp overview. The sample reports all five local readiness checks missing:
App ID, App Secret, Embedded Signup Configuration ID, webhook verify token and
public HTTPS webhook URL. **This is a local test configuration, not evidence
that these values are missing in production or the Nexadly Meta app.** No
secret values were read or recorded and no provider call or setting change
occurred. [Sanitized local receipt](../outputs/dec4-current-ui-backend/meta-local-readiness.json).

Before entering the user's supplied phone, identify its intended role in the
actual Meta form. Use company-controlled contact details for company
verification; select the customer's intended sender only in the WhatsApp
onboarding flow. Do not copy one phone into every field merely to finish setup.

## Source-access limits

The official developer pages above were readable through web retrieval during
this review. The Meta Business Help Center business-verification links
redirected to a login/temporary-block page in that retrieval environment.
The linked retirement blog could not be retrieved directly, but the dedicated
official Access Verification documentation itself contained the explicit
retirement notice. No third-party tutorial was used to override current Meta
requirements. No approval turnaround is promised.
