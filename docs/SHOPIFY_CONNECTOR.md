# Shopify connector

NexaFlow's standalone Shopify connector uses a NexaFlow workspace admin's session to connect a store. It requests `read_orders` and stores the Shopify OAuth credentials encrypted. The OAuth callback requires the signed Shopify query and a short-lived cookie from the browser that started the connection. The Shopify store can be connected to one NexaFlow workspace at a time.

## Stage a connection

1. Configure `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` on the API. Use public HTTPS web and API hosts on the same site and set the canonical `API_URL` and `WEB_URL`.
2. In the Shopify app configuration, allow `https://<api-host>/api/v1/integrations/oauth/shopify/callback` as the OAuth redirect URI.
3. In NexaFlow **Dashboard → Integrations**, connect Shopify using the store's `*.myshopify.com` domain. Complete approval in the same browser.
4. Point Shopify's `orders/create` and `orders/paid` subscriptions to the HTTPS webhook URL shown on the connection. The provider must send the raw-body HMAC and exact Shopify shop domain.
5. Select **Shopify order created** or **Shopify order paid** in the flow builder. The event provides `orderId`, `orderName`, `total`, `currency`, and `shopifyTopic`. Validate on a test store with a contact that has consented to any configured messaging.

Order events are claimed once per connection, signed order ID, and topic. The receipt and matching flow runs are saved together. The existing flow worker processes scheduled runs on its 30-second scan. A later order from the same contact can start another flow. Existing Shopify contact tags still fire the tag-added trigger only when a tag is first added. Orders without a usable contact phone are skipped.

Existing OAuth connections need one reconnect to establish the verified store binding. Reconnecting the same store from the same workspace keeps its webhook URL and order receipts. Older duplicate OAuth connections across workspaces must be resolved before reconnecting. Rotating the platform's Shopify app secret also requires reconnecting the affected stores. Manually signed legacy Shopify webhooks keep their per-connection signing secret.

This setup requires webhook subscription registration and acceptance on a Shopify test store. Shopify Admin embedding, managed installation and token exchange, automated subscription and uninstall handling, protected customer data access and privacy webhooks, and Shopify App Store review are separate release work.

[Shopify standalone OAuth](https://shopify.dev/docs/apps/build/authentication-authorization/authenticate-standalone-apps) · [Shopify webhook verification](https://shopify.dev/docs/apps/build/webhooks/verify-deliveries)
