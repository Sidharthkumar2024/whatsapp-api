-- Publish additional built-in chatbot starters as reference data.
-- Installs copy the graph into an inactive, unpublished customer flow.
-- Existing templates and any workspace drafts are preserved.
INSERT INTO "FlowTemplate" ("id", "slug", "name", "industry", "description", "definition", "isPublic", "updatedAt")
VALUES
  (
    'builtin-welcome-services-menu',
    'welcome-services-menu',
    'Welcome and services menu',
    'general',
    'Greets first-time contacts and routes service inquiries, booking requests, and team handoffs.',
    $flow$
{"starterTrigger":{"trigger":"first_message"},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"menu"},
  {"id":"menu","type":"BUTTONS","config":{"body":"Welcome! What would you like help with? You can reply STOP to opt out.","buttons":[{"id":"services","title":"Services"},{"id":"booking","title":"Appointments"},{"id":"team","title":"Talk to the team"}],"waitForButtonReply":true,"fallbackTemplateId":null},"branches":{"button:services":"services","button:booking":"booking","button:team":"transfer","typed":"transfer"}},
  {"id":"services","type":"MESSAGE","config":{"text":"Tell our team what service you are looking for, and we can share the available options.","fallbackTemplateId":null},"next":"transfer"},
  {"id":"booking","type":"MESSAGE","config":{"text":"Tell us which service you would like to book and when you are free. The team can check availability.","fallbackTemplateId":null},"next":"transfer"},
  {"id":"transfer","type":"AGENT_TRANSFER","config":{},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"New WhatsApp welcome-menu request"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-business-lead-intake',
    'business-lead-intake',
    'New customer inquiry',
    'general',
    'Collects the customer’s name and request, creates a lead, and alerts the team. Starts on inquiry keywords.',
    $flow$
{"starterTrigger":{"trigger":"keyword","triggerKeywords":["inquiry","enquiry","quote"]},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"name"},
  {"id":"name","type":"ASK_QUESTION","config":{"question":"What name should we use for your inquiry?","saveAs":"customer_name","answerType":"text","minLength":2,"maxLength":80,"retries":2,"timeoutSeconds":3600},"branches":{"answered":"request","gave_up":"transfer","timeout":"end"}},
  {"id":"request","type":"ASK_QUESTION","config":{"question":"What can we help you with? Include any relevant deadline or budget. You can reply STOP to opt out.","saveAs":"customer_request","answerType":"text","minLength":2,"maxLength":250,"retries":2,"timeoutSeconds":3600},"branches":{"answered":"lead","gave_up":"transfer","timeout":"end"}},
  {"id":"lead","type":"CREATE_LEAD","config":{"title":"WhatsApp inquiry from {{customer_name}}"},"next":"details"},
  {"id":"details","type":"ADD_NOTE","config":{"text":"New lead from {{customer_name}}: {{customer_request}}"},"next":"transfer"},
  {"id":"transfer","type":"AGENT_TRANSFER","config":{},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"New qualified WhatsApp inquiry"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-appointment-self-booking',
    'appointment-self-booking',
    'Book an available appointment',
    'services',
    'Offers real appointment slots, then holds and confirms the selected time. Configure availability and a default service before use.',
    $flow$
{"starterTrigger":{"trigger":"keyword","triggerKeywords":["book","appointment"]},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"availability"},
  {"id":"availability","type":"BOOK_APPOINTMENT","config":{"days":7,"timeoutMinutes":60},"branches":{"booked":"confirmation","no_time":"no_time","gave_up":"transfer","timeout":"end"}},
  {"id":"confirmation","type":"MESSAGE","config":{"text":"Your {{appointment_service}} appointment is confirmed for {{appointment_day}} at {{appointment_time}}. Reply here if you need help changing it.","fallbackTemplateId":null},"next":"end"},
  {"id":"no_time","type":"MESSAGE","config":{"text":"There are no times available to book right now. Our team can help you find another time.","fallbackTemplateId":null},"next":"transfer"},
  {"id":"transfer","type":"AGENT_TRANSFER","config":{},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"Appointment needs assistance"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-clinic-visit-assistance',
    'clinic-visit-assistance',
    'Clinic visit assistance',
    'clinic',
    'Routes requests to schedule or change a clinic visit. Collects an appointment reference, with human review for changes.',
    $flow$
{"starterTrigger":{"trigger":"keyword","triggerKeywords":["clinic","reschedule visit"]},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"request"},
  {"id":"request","type":"BUTTONS","config":{"body":"How can our clinic help with your visit? Please keep medical details out of chat.","buttons":[{"id":"new","title":"Schedule a visit"},{"id":"change","title":"Change a visit"},{"id":"team","title":"Talk to reception"}],"waitForButtonReply":true,"fallbackTemplateId":null},"branches":{"button:new":"new","button:change":"reference","button:team":"transfer","typed":"transfer"}},
  {"id":"new","type":"MESSAGE","config":{"text":"Tell reception which day or time would suit you. We will check appointment availability.","fallbackTemplateId":null},"next":"transfer"},
  {"id":"reference","type":"ASK_QUESTION","config":{"question":"Please share your appointment reference if you have it.","saveAs":"appointment_reference","answerType":"text","minLength":2,"maxLength":50,"retries":2,"timeoutSeconds":3600},"branches":{"answered":"details","gave_up":"transfer","timeout":"end"}},
  {"id":"details","type":"ADD_NOTE","config":{"text":"Customer asked to change appointment {{appointment_reference}}."},"next":"transfer"},
  {"id":"transfer","type":"AGENT_TRANSFER","config":{},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"Clinic visit request"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-shopify-order-support',
    'shopify-order-support',
    'Shopify order support',
    'ecommerce',
    'Collects an order reference for tracking, delivery, or returns and sends it to your team for a real store lookup.',
    $flow$
{"starterTrigger":{"trigger":"keyword","triggerKeywords":["track order","return order","order help"]},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"topic"},
  {"id":"topic","type":"BUTTONS","config":{"body":"Which part of your order can we help with?","buttons":[{"id":"tracking","title":"Track a package"},{"id":"returns","title":"Return an order"},{"id":"team","title":"Talk to support"}],"waitForButtonReply":true,"fallbackTemplateId":null},"branches":{"button:tracking":"track","button:returns":"returns","button:team":"transfer","typed":"transfer"}},
  {"id":"track","type":"ASK_QUESTION","config":{"question":"Enter the order number from your confirmation email. Our team can check the latest shipping information.","saveAs":"order_reference","answerType":"text","minLength":2,"maxLength":50,"retries":2,"timeoutSeconds":3600},"branches":{"answered":"tracking_note","gave_up":"transfer","timeout":"end"}},
  {"id":"returns","type":"ASK_QUESTION","config":{"question":"Enter the order number for the return. Our team can check your order and return options.","saveAs":"order_reference","answerType":"text","minLength":2,"maxLength":50,"retries":2,"timeoutSeconds":3600},"branches":{"answered":"return_note","gave_up":"transfer","timeout":"end"}},
  {"id":"tracking_note","type":"ADD_NOTE","config":{"text":"Shopify order tracking requested for {{order_reference}}."},"next":"transfer"},
  {"id":"return_note","type":"ADD_NOTE","config":{"text":"Shopify return requested for {{order_reference}}."},"next":"transfer"},
  {"id":"transfer","type":"AGENT_TRANSFER","config":{},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"Shopify order needs support"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-faq-and-business-hours',
    'faq-and-business-hours',
    'Help menu and business hours',
    'general',
    'Answers how to reach the team and checks workspace business hours before a handoff.',
    $flow$
{"starterTrigger":{"trigger":"keyword","triggerKeywords":["help","faq","support"]},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"help"},
  {"id":"help","type":"BUTTONS","config":{"body":"What would you like to know? You can reply STOP to opt out.","buttons":[{"id":"hours","title":"Team availability"},{"id":"services","title":"Services and prices"},{"id":"team","title":"Talk to the team"}],"waitForButtonReply":true,"fallbackTemplateId":null},"branches":{"button:hours":"hours","button:services":"services","button:team":"hours","typed":"hours"}},
  {"id":"services","type":"MESSAGE","config":{"text":"Tell us which service you are interested in so our team can share the relevant details and pricing.","fallbackTemplateId":null},"next":"hours"},
  {"id":"hours","type":"BUSINESS_HOURS_CHECK","config":{},"branches":{"open":"open","closed":"closed"}},
  {"id":"open","type":"MESSAGE","config":{"text":"Our team is currently available. Leave your question here and someone can reply in this chat.","fallbackTemplateId":null},"next":"transfer"},
  {"id":"closed","type":"MESSAGE","config":{"text":"Our team is currently outside business hours. Leave your question here so we can review it when we return.","fallbackTemplateId":null},"next":"notify"},
  {"id":"transfer","type":"AGENT_TRANSFER","config":{},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"WhatsApp help request"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-service-feedback-rating',
    'service-feedback-rating',
    'Service feedback and rating',
    'general',
    'Asks for a 1–5 rating and follows up on low scores. Sends feedback to the team without requiring an external review link.',
    $flow$
{"starterTrigger":{"trigger":"keyword","triggerKeywords":["feedback","rate service"]},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"rating"},
  {"id":"rating","type":"ASK_QUESTION","config":{"question":"How was the service you received? Reply with a score from 1 to 5, where 5 is excellent.","saveAs":"service_rating","answerType":"choice","minLength":2,"maxLength":250,"retries":2,"timeoutSeconds":3600,"options":["1","2","3","4","5"]},"branches":{"answered":"route","gave_up":"transfer","timeout":"end"}},
  {"id":"route","type":"SWITCH","config":{"field":"service_rating"},"branches":{"1":"details","2":"details","3":"details","4":"positive","5":"positive","default":"details"}},
  {"id":"details","type":"ASK_QUESTION","config":{"question":"Thank you for being candid. What could we have done better?","saveAs":"feedback_details","answerType":"text","minLength":2,"maxLength":250,"retries":2,"timeoutSeconds":3600},"branches":{"answered":"feedback_note","gave_up":"transfer","timeout":"end"}},
  {"id":"feedback_note","type":"ADD_NOTE","config":{"text":"Customer rated service {{service_rating}}/5. Feedback: {{feedback_details}}"},"next":"transfer"},
  {"id":"positive","type":"ADD_NOTE","config":{"text":"Customer rated service {{service_rating}}/5."},"next":"thanks"},
  {"id":"thanks","type":"MESSAGE","config":{"text":"Thank you for taking the time to share your feedback.","fallbackTemplateId":null},"next":"end"},
  {"id":"transfer","type":"AGENT_TRANSFER","config":{},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"Service feedback needs a follow-up"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-catalog-and-quote-request',
    'catalog-and-quote-request',
    'Catalog and quote request',
    'ecommerce',
    'Offers a product catalog or captures a quote request. Connect a Meta catalog and configure the thumbnail product before publishing.',
    $flow$
{"starterTrigger":{"trigger":"keyword","triggerKeywords":["catalog","catalogue","product quote"]},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"menu"},
  {"id":"menu","type":"BUTTONS","config":{"body":"Would you like to browse our products or ask for a quote?","buttons":[{"id":"browse","title":"Browse products"},{"id":"quote","title":"Get a quote"},{"id":"team","title":"Talk to our team"}],"waitForButtonReply":true,"fallbackTemplateId":null},"branches":{"button:browse":"catalog","button:quote":"quote","button:team":"transfer","typed":"transfer"}},
  {"id":"catalog","type":"CATALOG","config":{"body":"Browse our product catalog. For help with a product, reply here.","thumbnailProductId":"","fallbackTemplateId":null},"next":"end"},
  {"id":"quote","type":"ASK_QUESTION","config":{"question":"Which products and quantities should we include in the quote?","saveAs":"quote_request","answerType":"text","minLength":2,"maxLength":250,"retries":2,"timeoutSeconds":3600},"branches":{"answered":"lead","gave_up":"transfer","timeout":"end"}},
  {"id":"lead","type":"CREATE_LEAD","config":{"title":"WhatsApp product quote"},"next":"quote_note"},
  {"id":"quote_note","type":"ADD_NOTE","config":{"text":"Requested product quote: {{quote_request}}"},"next":"transfer"},
  {"id":"transfer","type":"AGENT_TRANSFER","config":{},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"Product quote requested"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-invoice-payment-assistance',
    'invoice-payment-assistance',
    'Invoice payment assistance',
    'payments',
    'Routes requests to pay, report a payment, or ask about an invoice. The team verifies the invoice and provides the correct payment details.',
    $flow$
{"starterTrigger":{"trigger":"keyword","triggerKeywords":["invoice help","payment help","already paid"]},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"payment"},
  {"id":"payment","type":"BUTTONS","config":{"body":"Choose how we can help with your invoice. Never share an OTP, card number, or password here.","buttons":[{"id":"pay","title":"How to pay"},{"id":"paid","title":"Already paid"},{"id":"team","title":"Talk to billing"}],"waitForButtonReply":true,"fallbackTemplateId":null},"branches":{"button:pay":"invoice","button:paid":"paid","button:team":"transfer","typed":"transfer"}},
  {"id":"invoice","type":"ASK_QUESTION","config":{"question":"Which invoice do you want to pay? Share the invoice reference so our team can confirm the right payment options.","saveAs":"invoice_reference","answerType":"text","minLength":2,"maxLength":50,"retries":2,"timeoutSeconds":3600},"branches":{"answered":"invoice_note","gave_up":"transfer","timeout":"end"}},
  {"id":"paid","type":"ASK_QUESTION","config":{"question":"Which invoice have you paid? Share the invoice reference and our billing team will check it.","saveAs":"invoice_reference","answerType":"text","minLength":2,"maxLength":50,"retries":2,"timeoutSeconds":3600},"branches":{"answered":"paid_note","gave_up":"transfer","timeout":"end"}},
  {"id":"invoice_note","type":"ADD_NOTE","config":{"text":"Customer requested payment options for invoice {{invoice_reference}}."},"next":"transfer"},
  {"id":"paid_note","type":"ADD_NOTE","config":{"text":"Customer reported payment for invoice {{invoice_reference}}. Confirm against the billing records before updating it."},"next":"transfer"},
  {"id":"transfer","type":"AGENT_TRANSFER","config":{},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"Invoice payment assistance requested"},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-opt-in-follow-up-triage',
    'opt-in-follow-up-triage',
    'Opted-in follow-up request',
    'general',
    'When your team applies the follow_up_requested tag, creates an internal follow-up lead and notifies the team. Sends no customer message.',
    $flow$
{"starterTrigger":{"trigger":"tag_added","triggerKeywords":["follow_up_requested"]},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"lead"},
  {"id":"lead","type":"CREATE_LEAD","config":{"title":"Requested customer follow-up"},"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"Customer follow-up requested","body":"Review the contact’s request and confirm the appropriate channel before reaching out."},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-shopify-paid-order-notice',
    'shopify-paid-order-notice',
    'Shopify paid order notice',
    'ecommerce',
    'Notifies the team when the connected Shopify store reports a paid order. Sends no customer message.',
    $flow$
{"starterTrigger":{"trigger":"shopify_order_paid"},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"Shopify payment confirmed","body":"Shopify reported payment for order {{orderName}}. Review it in the connected store."},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  ),
  (
    'builtin-shopify-fulfilled-order-notice',
    'shopify-fulfilled-order-notice',
    'Shopify fulfillment notice',
    'ecommerce',
    'Notifies the team when Shopify reports order fulfillment. Sends no customer message.',
    $flow$
{"starterTrigger":{"trigger":"shopify_order_fulfilled"},"nodes":[
  {"id":"start","type":"START","config":{},"isEntry":true,"next":"notify"},
  {"id":"notify","type":"NOTIFY_AGENT","config":{"title":"Shopify order fulfilled","body":"Shopify reported fulfillment for order {{orderName}}. Review the order in the connected store."},"next":"end"},
  {"id":"end","type":"END","config":{}}
]}
$flow$,
    TRUE,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("slug") DO NOTHING;
