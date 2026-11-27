# Shopify connector

NexaFlow's standalone Shopify connector uses a NexaFlow workspace admin's session to connect a store. It requests `read_orders` and stores the Shopify OAuth credentials encrypted. The OAuth callback requires the signed Shopify query and a short-lived cookie from the browser that started the connection. The Shopify store can be connected to one NexaFlow workspace at a time.

## Stage a connection

1. Configure `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` on the API. Use public HTTPS web and API hosts on the same site and set the canonical `API_URL` and `WEB_URL`.
2. In the Shopify app configuration, allow `https://<api-host>/api/v1/integrations/oauth/shopify/callback` as the OAuth redirect URI.
3. In NexaFlow **Dashboard → Integrations**, connect Shopify using the store's `*.myshopify.com` domain. Complete approval in the same browser.
4. Point Shopify's `orders/create`, `orders/paid`, `orders/fulfilled`, and `order_transactions/create` subscriptions to the HTTPS webhook URL shown on the connection. The provider must send the raw-body HMAC and exact Shopify shop domain.
5. Select **Shopify order created**, **Shopify order paid**, **Shopify order fulfilled**, or **Shopify payment failed** in the flow builder. Events provide `orderId`, `orderName`, `total`, `currency`, and `shopifyTopic`. Validate on a test store with a contact that has consented to any configured messaging.

Order events are claimed once per connection, signed order ID, and topic. The receipt and matching flow runs are saved together. The existing flow worker processes scheduled runs on its 30-second scan. A later order from the same contact can start another flow. Existing Shopify contact tags still fire the tag-added trigger only when a tag is first added. Orders without a usable contact phone are skipped.

**Shopify order fulfilled** checks for a fully fulfilled order. **Shopify payment failed** requires an OAuth-connected store with access to the order's protected phone data. It resolves the exact signed transaction from the connected store and triggers once per failed authorization, sale or capture for an order that is still unpaid and active. This event adds `transactionId`, `transactionKind`, `transactionStatus`, and `errorCode`. Failures that do not create a Shopify order transaction require a separate provider workflow. Both triggers require an existing contact with recorded WhatsApp consent and respect the Inbox chatbot pause. [Shopify webhook topics and payloads](https://shopify.dev/docs/api/webhooks/latest) · [Shopify OrderTransaction](https://shopify.dev/docs/api/admin-graphql/latest/objects/OrderTransaction)

Existing OAuth connections need one reconnect to establish the verified store binding. Reconnecting the same store from the same workspace keeps its webhook URL and order receipts. Older duplicate OAuth connections across workspaces must be resolved before reconnecting. Rotating the platform's Shopify app secret also requires reconnecting the affected stores. Manually signed legacy Shopify webhooks keep their per-connection signing secret.

Payment and checkout verification refresh a connected store's expiring offline credential before use and save the rotated credential encrypted. A dormant store whose refresh credential has expired needs to reconnect. [Shopify offline token refresh](https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens#token-refresh)

## Recover an abandoned checkout

For an OAuth-connected store, add the `checkouts/create` and `checkouts/update` webhook subscriptions and configure **Automation → Auto reminders → Abandoned cart** with an approved marketing template. Configure at least one positive delay and record the shopper's WhatsApp opt-in. The store must grant access to abandoned checkouts and protected checkout phone data.

Checkout webhooks create a pending candidate and refresh it when Shopify reports newer activity. A webhook does not apply an abandoned-cart tag or launch a message flow. Before sending, the worker checks the same store and checkout with Shopify Admin GraphQL, confirms the checkout is still recoverable, verifies the current billing or shipping phone, and uses Shopify's current recovery link. When Shopify cannot confirm the match, the worker waits within the rule's due window. [Shopify abandoned checkouts](https://shopify.dev/docs/api/admin-graphql/latest/queries/abandonedCheckouts)

The checkout `token` and order `checkout_token` match the purchase to its own checkout. A created or paid order with the matching token closes the candidate even when the order webhook has no phone. An unrelated order leaves the checkout unchanged. Use the latest Shopify webhook payload fields. [Shopify checkout token changes](https://shopify.dev/changelog/posts/removed-checkout-id-from-checkouts-and-orders-webhooks)

Stage this with a consenting test contact, an abandoned checkout, a checkout completed before the first reminder, and an unrelated purchase by the same contact. Live provider delivery and automated subscription registration are separate acceptance checks.

This setup requires webhook subscription registration and acceptance on a Shopify test store. Shopify Admin embedding, managed installation and token exchange, automated subscription and uninstall handling, protected customer data access and privacy webhooks, and Shopify App Store review are separate release work.

[Shopify standalone OAuth](https://shopify.dev/docs/apps/build/authentication-authorization/authenticate-standalone-apps) · [Shopify webhook verification](https://shopify.dev/docs/apps/build/webhooks/verify-deliveries)
