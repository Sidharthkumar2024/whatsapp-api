# Nexadly: पूरी feature list (24 दिसंबर 2026)

यह सूची लोकल branch के कोड से बनी है। Live साइट पर ये सब deploy के बाद ही दिखेंगे।

**निशान का मतलब**
- **तैयार:** कोड और स्क्रीन दोनों बने हैं और लोकल टेस्ट पास हैं।
- **Setup चाहिए:** कोड बना है, पर असली account, key या Meta की मंज़ूरी के बाद चलेगा। असली सेवा से जाँच बाकी है।
- **आने वाला:** अभी ग्राहक इसे इस्तेमाल नहीं कर सकता।

## 1. Channels
| Feature | हाल |
|---|---|
| WhatsApp नंबर, "Connect now" से | Setup चाहिए: Meta app और मंज़ूरी |
| WhatsApp Business app वाला नंबर साथ चलाना | Setup चाहिए: Meta की मंज़ूरी |
| Instagram और Facebook Messenger | Setup चाहिए: Meta app |
| Website live chat | तैयार |
| Telegram | Setup चाहिए: bot |
| SMS और Email | Setup चाहिए: भेजने वाली सेवा |

## 2. Team inbox
| Feature | हाल |
|---|---|
| सारे channels एक inbox में | तैयार |
| Chat agent को देना, teams, labels, notes, saved replies | तैयार |
| Business hours, auto reply, देर की चेतावनी (SLA) | तैयार |
| Roles और permission | तैयार |
| ग्राहक की WhatsApp call उठाना | Setup चाहिए: Meta calling और audio server |
| **नया:** ग्राहक को WhatsApp call करना | Setup चाहिए: ऊपर वाला, और ग्राहक की अनुमति |

## 3. Campaigns
| Feature | हाल |
|---|---|
| Broadcast: अभी भेजें, बाद में भेजें, बार-बार भेजें | Setup चाहिए: जुड़ा हुआ नंबर |
| Templates और template library | Setup चाहिए: Meta की मंज़ूरी |
| न पहुँचे marketing मैसेज को अपने-आप दोबारा भेजना | Setup चाहिए: जुड़ा हुआ नंबर |
| Drip sequence, reminders, segments, contact groups | तैयार |
| Campaign की report | तैयार |
| Click-to-WhatsApp ads | Setup चाहिए: Meta ads account |

## 4. Chatbot और forms
| Feature | हाल |
|---|---|
| Chatbot builder: triggers, buttons, list menu, शर्तें | तैयार |
| Chatbot के अंदर payment | Setup चाहिए: payment gateway |
| Chatbot का दूसरी भाषा में अनुवाद | Setup चाहिए: AI key |
| WhatsApp forms | Setup चाहिए: Meta |
| Keyword और auto reply | तैयार |

## 5. AI
| Feature | हाल |
|---|---|
| Vani: बोलकर पूछें, जैसे आज किसे call करना है | कुछ सवाल अभी चलते हैं, बाकी के लिए AI key |
| Chat में जवाब देने वाले AI agents और knowledge base | Setup चाहिए: AI key |
| मैसेज, template और image बनाना | Setup चाहिए: AI key |
| जवाब के सुझाव, ग्राहक का mood, lead score | Setup चाहिए: AI key |
| Claude और ChatGPT से जोड़ना (AI apps) | Setup चाहिए: public HTTPS server |

## 6. Sales और commerce
| Feature | हाल |
|---|---|
| Contacts, import और उसकी history | तैयार |
| Contacts मिलाना, **नया:** गलती से मिले contact को फिर अलग करना | तैयार |
| Leads, pipeline, follow-up, tasks | तैयार |
| 99acres, IndiaMART और फ़ॉर्म की leads | Setup चाहिए: उनका account |
| Orders, products और store | Setup चाहिए: Shopify या WooCommerce |
| Chat में payment link: Razorpay, Cashfree, PhonePe, PayU, Stripe | Setup चाहिए: business की अपनी key |
| Appointment booking | तैयार |

## 7. Integrations
| कैसे जुड़ता है | कौन |
|---|---|
| Login करके | Shopify, WooCommerce, Google Sheets, Google Calendar, Calendly, Slack, HubSpot, Zoho CRM, Pipedrive, Salesforce |
| Webhook का पता डालकर | Zapier, Make, n8n, Pabbly, Integrately, viaSocket, Zoho Flow, Shiprocket, Custom webhook |
| Key डालकर | LeadSquared, Freshsales |

Login वाले हर integration में उस company के पास हमारा app register करना होगा। सिर्फ़ WooCommerce को इसकी ज़रूरत नहीं।

## 8. Partner और white label
| Feature | हाल |
|---|---|
| ग्राहक, demo account, plans, invoices, wallet | तैयार |
| अपना logo, रंग और menu | तैयार |
| अपना domain | Setup चाहिए: DNS और server |
| Team, API keys, support tickets, audit log | तैयार |

## 9. Super admin
| Feature | हाल |
|---|---|
| Partners, ग्राहक, plans, feature चालू/बंद | तैयार |
| नंबरों की सेहत, announcements, "Waiting for you" सूची | तैयार |
| **नया:** खतरनाक sending वाले accounts देखना, रोकना या छोड़ना | तैयार |
| **नया:** हर wallet को उसके लेनदेन से मिलाना | तैयार |

## 10. Billing
| Feature | हाल |
|---|---|
| Plans, इस्तेमाल की सीमा, invoices, wallet | तैयार |
| Plan का online payment | Setup चाहिए: payment gateway |
| WhatsApp मैसेज का पैसा | ग्राहक Meta को सीधे देता है |
| AI credits का पैसा काटना | बंद है, दाम तय होने बाकी हैं |

## आने वाले features
- WhatsApp call पर बोलने वाला AI
- WhatsApp groups (Meta सिर्फ़ Official Business Account को देता है)
- WhatsApp Status और Channels पर post (Meta की API नहीं है)
- Google Ads, Social publishing, Ads planner और Review requests का ग्राहकों के लिए खुलना
