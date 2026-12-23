# Ask for Reviews through the customer's Meta account

A customer can send an HTTPS review link in a Meta-approved WhatsApp template to opted-in recipients. The customer uses the verified primary number in their workspace. Meta bills that account under its own billing configuration.

## Set up and verify

1. In the Customer portal, open **WhatsApp settings** and complete Meta Embedded Signup with the customer's business account and primary number. Manage the payment method in WhatsApp Manager and check the number's messaging status in Nexa Flow.
2. In **Templates**, sync or submit a body-only review template on that account. Its first body variable is the business name, and its second is the review link. Extra consecutive body variables can be filled when preparing the request. The sender and template must remain valid at dispatch.
3. In **Ask for Reviews**, enter the business name and link, select an approved template, and enter the opted-in numbers. Send now or schedule a date and time.
4. For production acceptance, use one explicitly opted-in test number. Check the delivery status in the recipient report and the charge in the customer's Meta account.

## Sending and reports

- The review workflow enforces opt-in confirmation, campaign quotas, per-number throttling and signed delivery updates. Numbers are normalized and deduplicated. The worker checks the recipient's opt-out state at dispatch.
- New requests store the selected Meta account and phone number. The worker checks that binding and confirms the template approval on the same Meta account before initial dispatch and retry. If the number has changed, create a new request for the new connection.
- Post-visit requests use the same sender and template checks. They require the separate review follow-up consent collected in booking.
- An eligible resume skips recipients already accepted by Meta. Delivery totals follow the latest recorded status per recipient. The customer report shows recipient status and failure details. Super Admin sees aggregate customer delivery. Partner and White Label operators see delivery for their own customer workspaces.

## Existing batches

Historical campaign and wallet records stay available for reconciliation. Older pending batches made before sender binding require a new request using the customer's verified number. Check previously accepted recipients before creating the replacement audience. Signed late callbacks can still reconcile the original wallet debit where one exists.
