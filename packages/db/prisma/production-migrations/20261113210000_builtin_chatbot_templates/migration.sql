-- Make the built-in starter catalog available on every migrated database.
-- Keep existing definitions and visibility when a built-in slug already exists.
INSERT INTO "FlowTemplate" ("id", "slug", "name", "industry", "description", "definition", "isPublic", "updatedAt")
VALUES
  (
    'builtin-salon-booking',
    'salon-booking',
    'Salon booking assistant',
    'salon',
    'Greets customers, captures booking intent, tags price inquiries.',
    $flow$
{"nodes":[
  {"id":"start","type":"START","isEntry":true,"config":{},"next":"greet"},
  {"id":"greet","type":"MESSAGE","config":{"text":"Hi! I can help you book at our salon. Reply BOOK for slots or PRICES for our menu."},"next":"wait"},
  {"id":"wait","type":"WAIT_FOR_REPLY","config":{},"next":"classify"},
  {"id":"classify","type":"AI_CLASSIFY_INTENT","config":{"labels":["book","prices","general"]},"branches":{"book":"book_tag","prices":"price_tag","default":"end"}},
  {"id":"book_tag","type":"ADD_TAG","config":{"tag":"booking_intent"},"next":"end"},
  {"id":"price_tag","type":"ADD_TAG","config":{"tag":"price_inquiry"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-clinic-reminders',
    'clinic-reminders',
    'Clinic appointment reminders',
    'clinic',
    'Triggered when an appointment is booked; sends confirmation template.',
    $flow$
{"nodes":[
  {"id":"start","type":"START","isEntry":true,"config":{},"next":"confirm"},
  {"id":"confirm","type":"MESSAGE","config":{"text":"Your appointment is confirmed for {{scheduledAt}}. Reply RESCHEDULE if you need to change."},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-ecommerce-order-tracking',
    'ecommerce-order-tracking',
    'E-commerce order tracking',
    'ecommerce',
    'Keyword flow for order status inquiries.',
    $flow$
{"nodes":[
  {"id":"start","type":"START","isEntry":true,"config":{},"next":"ask"},
  {"id":"ask","type":"MESSAGE","config":{"text":"Please share your order ID (e.g. ORD-12345) and we'll update you."},"next":"extract"},
  {"id":"extract","type":"AI_EXTRACT_DATA","config":{"fields":["orderId"]},"next":"tag"},
  {"id":"tag","type":"ADD_TAG","config":{"tag":"order_inquiry"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-real-estate-lead',
    'real-estate-lead',
    'Real estate lead qualification',
    'real_estate',
    'Qualifies budget and creates a lead from conversation.',
    $flow$
{"nodes":[
  {"id":"start","type":"START","isEntry":true,"config":{},"next":"intro"},
  {"id":"intro","type":"MESSAGE","config":{"text":"Thanks for your interest! What's your budget range and preferred location?"},"next":"wait"},
  {"id":"wait","type":"WAIT_FOR_REPLY","config":{},"next":"lead"},
  {"id":"lead","type":"CREATE_LEAD","config":{"title":"Property inquiry — {{triggerText}}"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-coaching-inquiry',
    'coaching-inquiry',
    'Coaching inquiry follow-up',
    'coaching',
    'Tags coaching leads and suggests AI reply.',
    $flow$
{"nodes":[
  {"id":"start","type":"START","isEntry":true,"config":{},"next":"tag"},
  {"id":"tag","type":"ADD_TAG","config":{"tag":"coaching_lead"},"next":"ai"},
  {"id":"ai","type":"AI_RESPONSE","config":{"autoSend":false},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-payment-follow-up',
    'payment-follow-up',
    'Payment follow-up',
    'payments',
    'Polite payment reminder with compliance check.',
    $flow$
{"nodes":[
  {"id":"start","type":"START","isEntry":true,"config":{},"next":"check"},
  {"id":"check","type":"AI_COMPLIANCE_CHECK","config":{"text":"Reminder: your invoice is due. Reply PAID once completed."},"next":"send"},
  {"id":"send","type":"MESSAGE","config":{"text":"Reminder: your invoice is due. Reply PAID once completed."},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("slug") DO NOTHING;
