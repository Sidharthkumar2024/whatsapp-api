# Nexadly: pending और future features (26 दिसंबर 2026)

यह सूची code और live server की setting देखकर बनी है। जो बन चुका है उसकी सूची `FEATURE_LIST_2026-12-24.md` में है।

## 1. बना हुआ है, पर live पर चालू नहीं

| Feature | क्यों रुका है | किसे करना है |
|---|---|---|
| AI agents, Vani के बाकी सवाल, AI से मैसेज और image, अनुवाद | Live पर कोई AI key नहीं है | आप key डालें |
| बार-बार जाने वाला broadcast (रोज़, हफ़्ते, महीने) | Server पर switch बंद है | असली नंबर पर टेस्ट, फिर चालू |
| WhatsApp call उठाना और करना | Server पर switch बंद है, Meta calling और audio server की जाँच बाकी | टेस्ट, फिर चालू |
| Instagram और Facebook Messenger | Meta की permission बाकी, public के लिए बंद | Meta App Review |
| Meta ads और click-to-WhatsApp ads | Meta की permission बाकी, public के लिए बंद | Meta App Review |
| Facebook catalog में product भेजना | `catalog_management` permission बाकी | Meta App Review |
| Shopify, Google Sheets, Google Calendar, HubSpot, Zoho CRM, Slack, Calendly, Pipedrive, Salesforce | हर company के पास हमारा app register नहीं है | आपका developer account, फिर setup |
| Google से signup | Server पर switch बंद है | Google app, फिर चालू |
| Partner का अपने ग्राहक से online payment लेना | Server पर switch बंद है | एक असली payment टेस्ट |
| Partner के नाम का Android app | Server पर switch बंद है | Build setup |
| AI credits का पैसा काटना | दाम तय नहीं हैं | आप दाम तय करें |

## 2. अभी बनाना है

| काम | क्यों ज़रूरी है |
|---|---|
| Invoice में हमारा GSTIN, पता, SAC code और CGST/SGST/IGST का बँटवारा | अभी 18% tax लगता है, पर invoice में सिर्फ़ company का नाम और "Tax" आता है |
| Invoice की PDF email पर भेजना | अभी "plan active" का email जाता है, invoice Billing से download करना पड़ता है |
| Plan का अपने-आप renewal (UPI AutoPay या card) | अभी हर बार ग्राहक को खुद payment करना होता है |
| Backup की दूसरी copy server के बाहर | अभी सारे backup उसी server पर हैं |
| दूसरी company से नंबर लाना, "Connect now" से | अभी यह काम super admin हाथ से करता है |
| Ads planner, Google Ads और Review requests ग्राहकों के लिए खोलना | पेज बने हैं, ग्राहक के लिए "Coming soon" हैं |
| Mobile app से ग्राहक को WhatsApp call करना | अभी सिर्फ़ web में बना है |

## 3. Future में देने हैं

| Feature | हाल |
|---|---|
| WhatsApp call पर बोलने वाला AI | शुरुआती preview code है, ग्राहक के लिए नहीं |
| iPhone app | Code साझा है, पर Apple account, signing और टेस्ट बाकी |
| Play Store पर Android app | अभी APK download है |
| Google Business Profile: reviews देखना और जवाब देना | नहीं बना |
| App बंद होने पर भी call की घंटी | नहीं बना |

## 4. Meta अभी नहीं देता

- WhatsApp Status और Channels पर post: Meta की कोई API नहीं है।
- WhatsApp groups: सिर्फ़ Official Business Account को, एक group में 8 लोगों तक।

## 5. Meta और असली account पर जाँच बाकी

- Business verification और 250 से 2,000 की limit।
- Tech Provider की मंज़ूरी।
- एक असली plan payment, उसका invoice और renewal।
- WhatsApp Business app वाला नंबर साथ चलाना।
