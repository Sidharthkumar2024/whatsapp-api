# Shiprocket customer shipment updates

Shiprocket tracking callbacks can start a published shipment-status chatbot for an explicitly linked customer order and WhatsApp chat. An unlinked callback updates the connection's tracking snapshot and configured account alerts only.

## Set up

1. Connect Shiprocket in **Integrations** with the same security token configured as Shiprocket's `x-api-key`. Copy the `/webhooks/integrations/tracking/<connection>` callback URL into the provider. The legacy `/shiprocket/` route remains compatible.
2. Import the Shiprocket starter pack or its **Shipment status update** template and **Shipment status message** chatbot. New resources remain editable drafts. Submit the template to Meta and obtain approval, then review and publish/activate the chatbot.
3. Create or select an existing customer order in **Commerce → Orders**. The order must reference a customer with an existing WhatsApp conversation and recorded WhatsApp opt-in.
4. On the connected Shiprocket card, open **Link customer shipments**. Select the customer order and its accessible WhatsApp chat/number. Enter the exact merchant order reference sent as `order_id` in tracking callbacks and the shipment AWB. Save the binding before the status events you want to automate.
5. Send a provider test callback and inspect the actual response/flow run. Linking a shipment does not send a message or activate drafts. Live acceptance requires the real provider token, a working WhatsApp number and an approved template.

The callback's customer phone is never used to choose a recipient. A merchant reference alone is insufficient: the connection, tenant, merchant order reference and normalized AWB must all match the saved binding. The bound local order/contact/chat are checked again before scheduling. Cancelled orders, deleted/mismatched chats, disabled numbers, unavailable automation, missing consent and paused chatbots do not schedule customer messages.

## Trigger and variables

The chatbot trigger is **Shiprocket shipment status changed** (`shiprocket_shipment_status`). An empty trigger-keyword list accepts any new status; optional keywords match normalized status keys such as `out_for_delivery` or `rto_in_transit`. These keys normalize the provider's text; they do not invent or infer a delivery outcome.

The flow receives `shipmentAwb`, `shipmentOrderId`, `shipmentStatus`, `shipmentStatusKey`, local `orderId` and `integrationId`. It stays on the bound conversation's number. The starter uses the provider's actual status in an approved utility template. Normal send eligibility and provider failures still apply.

Each distinct status is claimed once per linked provider shipment, independently of letter case or repeated spacing. The receipt and due flow runs are persisted in one serializable transaction. Processing failures roll back the claim and return HTTP 503, so replay can retry. Previously received statuses do not automatically run after later publication, consent or unpausing. This mechanism deduplicates status updates; it does not impose a courier status progression or reinterpret an old callback as a current status.

Unlinking stops future customer scheduling for that shipment and preserves received receipts. It does not cancel a flow already claimed by the worker. Existing paused-chat cancellation and flow controls remain available.

## API

These authenticated routes require integration management, commerce management and conversation-read permissions. Tenant/user identity comes from authentication. Order/chat choices and saved bindings honor assignment and WhatsApp-number restrictions.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/v1/integrations/:id/shiprocket/shipments` | Latest 100 visible bindings |
| GET | `/api/v1/integrations/:id/shiprocket/shipment-options?orderId=...` | Up to 50 accessible WhatsApp conversations for that order's customer |
| POST | `/api/v1/integrations/:id/shiprocket/shipments` | Bind `{orderId, conversationId, providerOrderId, awb}` |
| DELETE | `/api/v1/integrations/:id/shiprocket/shipments/:bindingId` | Unlink an accessible binding |

Bindings and status receipts reuse tenant-scoped `IntegrationObjectLink` records. No migration or new provider credentials are needed. Integration/card connection and shipment binding remain separate actions, and existing Shopify/WooCommerce behavior is preserved.
