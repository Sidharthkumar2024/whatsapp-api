import type { TemplateStarter } from "./templateStarters";

type Localized = { title: string; body: string };
type LocalizedSample = string | readonly [english: string, hindi: string];
type StarterPair = {
  name: string;
  category: "UTILITY" | "MARKETING";
  industry: TemplateStarter["industry"];
  en: Localized;
  hi: Localized;
  samples: readonly LocalizedSample[];
};

const pairs: readonly StarterPair[] = [
  {
    name: "profile_change_confirmation", category: "UTILITY", industry: "general",
    en: { title: "Profile change confirmation", body: "The contact details on your account ending in {{1}} were updated on {{2}}. If you did not request this change, reply for help." },
    hi: { title: "प्रोफ़ाइल में बदलाव की पुष्टि", body: "अंतिम अंक {{1}} वाले आपके खाते की संपर्क जानकारी {{2}} को बदली गई। अगर आपने यह बदलाव नहीं किया, तो मदद के लिए जवाब दें।" },
    samples: ["4821", ["18 November", "18 नवंबर"]],
  },
  {
    name: "support_case_assigned", category: "UTILITY", industry: "general",
    en: { title: "Support case assigned", body: "Your support request {{1}} has been assigned to our team. We expect to share the next update by {{2}}." },
    hi: { title: "सहायता अनुरोध टीम को सौंपा गया", body: "आपका सहायता अनुरोध {{1}} हमारी टीम को सौंप दिया गया है। अगली जानकारी {{2}} तक देने की उम्मीद है।" },
    samples: ["SUP-482", ["5 PM today", "आज शाम 5 बजे"]],
  },
  {
    name: "document_ready_for_review", category: "UTILITY", industry: "general",
    en: { title: "Requested document is ready", body: "The document you requested for case {{1}} is ready. Sign in to your account and open Documents to review it." },
    hi: { title: "माँगा गया दस्तावेज़ तैयार है", body: "अनुरोध {{1}} के लिए माँगा गया दस्तावेज़ तैयार है। अपने खाते में साइन इन करके दस्तावेज़ अनुभाग में उसे देखें।" },
    samples: ["REQ-210"],
  },
  {
    name: "service_outage_restored", category: "UTILITY", industry: "general",
    en: { title: "Service restored", body: "Service for your account was restored at {{1}}. If you still experience the issue reported in case {{2}}, reply here." },
    hi: { title: "सेवा फिर से चालू है", body: "आपके खाते की सेवा {{1}} पर फिर चालू हो गई। अगर अनुरोध {{2}} में बताई गई समस्या अब भी है, तो यहीं जवाब दें।" },
    samples: [["2:30 PM", "दोपहर 2:30 बजे"], "INC-126"],
  },
  {
    name: "new_location_opening", category: "MARKETING", industry: "general",
    en: { title: "New location opening", body: "We're opening a new location in {{1}} on {{2}}. Reply for opening hours and directions." },
    hi: { title: "नई शाखा का उद्घाटन", body: "हम {{1}} को {{2}} में नई शाखा खोल रहे हैं। खुलने का समय और रास्ता जानने के लिए जवाब दें।" },
    samples: [["Indiranagar", "22 नवंबर"], ["22 November", "इंदिरानगर"]],
  },
  {
    name: "customer_feedback_invite", category: "UTILITY", industry: "general",
    en: { title: "Feedback on a completed request", body: "We closed your support request {{1}}. Reply with a rating from 1 to 5 for the help you received, if you would like to share feedback." },
    hi: { title: "पूरे हुए अनुरोध पर प्रतिक्रिया", body: "आपका सहायता अनुरोध {{1}} पूरा हो गया है। अगर आप मिली मदद पर प्रतिक्रिया देना चाहें, तो 1 से 5 के बीच की रेटिंग भेजें।" },
    samples: ["SUP-482"],
  },
  {
    name: "order_ready_for_pickup", category: "UTILITY", industry: "ecommerce",
    en: { title: "Order ready for pickup", body: "Order {{1}} is ready to collect from {{2}}. Bring your order reference when you visit." },
    hi: { title: "ऑर्डर लेने के लिए तैयार", body: "ऑर्डर {{1}} को {{2}} से ले सकते हैं। आने पर ऑर्डर नंबर साथ रखें।" },
    samples: ["ORD-5401", ["the Koramangala store", "कोरमंगला स्टोर"]],
  },
  {
    name: "order_return_received", category: "UTILITY", industry: "ecommerce",
    en: { title: "Return received", body: "We received the return for order {{1}} on {{2}}. We'll update you once we finish checking the item." },
    hi: { title: "वापस किया गया सामान मिला", body: "ऑर्डर {{1}} का लौटाया गया सामान हमें {{2}} को मिल गया। सामान की जाँच पूरी होने पर हम आपको जानकारी देंगे।" },
    samples: ["ORD-811", ["18 November", "18 नवंबर"]],
  },
  {
    name: "replacement_dispatched", category: "UTILITY", industry: "ecommerce",
    en: { title: "Replacement dispatched", body: "The replacement for order {{1}} has shipped. Use tracking number {{2}} on the carrier's website for the delivery estimate." },
    hi: { title: "बदला हुआ सामान भेज दिया गया", body: "ऑर्डर {{1}} का बदला हुआ सामान भेज दिया गया है। डिलीवरी की अनुमानित तारीख़ जानने के लिए कूरियर की वेबसाइट पर {{2}} ट्रैक करें।" },
    samples: ["ORD-892", "TRK-78132"],
  },
  {
    name: "back_in_stock_alert", category: "MARKETING", industry: "ecommerce",
    en: { title: "Product back in stock", body: "Good news, the {{1}} you were looking for is back in stock. Reply if you'd like help choosing a size or color." },
    hi: { title: "उत्पाद फिर से उपलब्ध है", body: "आपकी पसंद का {{1}} फिर से उपलब्ध है। आकार या रंग चुनने में मदद चाहिए तो जवाब दें।" },
    samples: [["linen shirt", "लिनेन शर्ट"]],
  },
  {
    name: "bundle_savings_offer", category: "MARKETING", industry: "ecommerce",
    en: { title: "Bundle savings offer", body: "Save {{1}} on our {{2}} bundle through {{3}}. Reply to see what comes in the bundle." },
    hi: { title: "बंडल पर बचत का ऑफ़र", body: "नमस्ते। {{1}} तक हमारे {{2}} बंडल पर {{3}} की बचत करें। बंडल में क्या-क्या है, जानने के लिए जवाब दें।" },
    samples: [["15%", "रविवार"], ["desk essentials", "डेस्क के ज़रूरी सामान"], ["Sunday", "15%"]],
  },
  {
    name: "delivery_address_confirmation", category: "UTILITY", industry: "ecommerce",
    en: { title: "Delivery address updated", body: "The delivery address for order {{1}} was updated as requested. The current postal code is {{2}}. Reply if you need to correct it." },
    hi: { title: "डिलीवरी का पता बदला गया", body: "आपके अनुरोध पर ऑर्डर {{1}} का डिलीवरी पता बदल दिया गया है। नया पिन कोड {{2}} है। इसे ठीक करना हो तो जवाब दें।" },
    samples: ["ORD-477", "560034"],
  },
  {
    name: "salon_waitlist_update", category: "UTILITY", industry: "salon",
    en: { title: "Salon waitlist opening", body: "A {{1}} appointment on {{2}} is available for your waitlist request {{3}}. Reply to ask us to hold the slot." },
    hi: { title: "सैलून प्रतीक्षा सूची में समय उपलब्ध", body: "प्रतीक्षा सूची अनुरोध {{1}} के लिए {{2}} को {{3}} का समय उपलब्ध है। समय रोकने का अनुरोध करने के लिए जवाब दें।" },
    samples: [["haircut", "WL-82"], ["Friday at 4 PM", "शुक्रवार शाम 4 बजे"], ["WL-82", "हेयरकट"]],
  },
  {
    name: "salon_stylist_reassigned", category: "UTILITY", industry: "salon",
    en: { title: "Stylist changed for an appointment", body: "Stylist {{1}} will take your appointment {{2}} at the original time. Reply if you would prefer to reschedule." },
    hi: { title: "अपॉइंटमेंट का स्टाइलिस्ट बदला", body: "आपकी अपॉइंटमेंट {{1}} तय समय पर स्टाइलिस्ट {{2}} लेंगे। समय बदलना चाहें तो जवाब दें।" },
    samples: [["Nisha", "APT-772"], ["APT-772", "निशा"]],
  },
  {
    name: "salon_appointment_deposit_received", category: "UTILITY", industry: "salon",
    en: { title: "Appointment deposit received", body: "We received your deposit of {{1}} for salon booking {{2}}. It will be applied to your bill at the visit." },
    hi: { title: "अपॉइंटमेंट की अग्रिम राशि मिली", body: "सैलून बुकिंग {{1}} के लिए {{2}} की अग्रिम राशि मिल गई है। यह राशि आपके विज़िट के बिल में समायोजित होगी।" },
    samples: [["₹500", "APT-458"], ["APT-458", "₹500"]],
  },
  {
    name: "salon_aftercare_instructions", category: "UTILITY", industry: "salon",
    en: { title: "Aftercare instructions ready", body: "The aftercare instructions requested during your salon appointment {{1}} are ready. Reply to receive the instructions from the team." },
    hi: { title: "सैलून सेवा के बाद देखभाल के निर्देश", body: "अपॉइंटमेंट {{1}} के दौरान माँगे गए देखभाल के निर्देश तैयार हैं। टीम से निर्देश मँगवाने के लिए जवाब दें।" },
    samples: ["APT-458"],
  },
  {
    name: "salon_first_visit_offer", category: "MARKETING", industry: "salon",
    en: { title: "First salon visit offer", body: "Save {{1}} on your first salon visit booked by {{2}}. Reply for eligible services and available times." },
    hi: { title: "पहली सैलून विज़िट पर ऑफ़र", body: "अपनी पहली सैलून विज़िट पर {{1}} की बचत करें। बुकिंग {{2}} तक करें। लागू सेवाएँ और उपलब्ध समय जानने के लिए जवाब दें।" },
    samples: ["15%", ["30 November", "30 नवंबर"]],
  },
  {
    name: "salon_consultation_invitation", category: "MARKETING", industry: "salon",
    en: { title: "Salon consultation invitation", body: "Our {{1}} consultations are now available at the salon. Reply if you would like to see the times and consultation price." },
    hi: { title: "सैलून परामर्श का आमंत्रण", body: "हमारे सैलून में अब {{1}} परामर्श उपलब्ध है। समय और परामर्श शुल्क जानने के लिए जवाब दें।" },
    samples: [["hair color", "हेयर कलर"]],
  },
  {
    name: "clinic_appointment_rescheduled", category: "UTILITY", industry: "clinic",
    en: { title: "Clinic visit rescheduled", body: "Your clinic appointment {{1}} has moved to {{2}}. Reply if you need us to check another time." },
    hi: { title: "क्लिनिक अपॉइंटमेंट का समय बदला", body: "आपकी क्लिनिक अपॉइंटमेंट {{1}} का नया समय {{2}} है। कोई और समय चाहिए तो जवाब दें।" },
    samples: ["CL-148", ["25 November at 10:30 AM", "25 नवंबर, सुबह 10:30 बजे"]],
  },
  {
    name: "clinic_checkin_instructions", category: "UTILITY", industry: "clinic",
    en: { title: "Clinic check-in instructions", body: "For your appointment {{1}}, please check in at {{2}} on arrival. Keep your appointment reference handy." },
    hi: { title: "क्लिनिक में चेक-इन के निर्देश", body: "अपॉइंटमेंट {{1}} के लिए आने पर {{2}} पर चेक-इन करें। अपना अपॉइंटमेंट नंबर तैयार रखें।" },
    samples: ["CL-912", ["the reception desk on Level 1", "पहली मंज़िल के रिसेप्शन"]],
  },
  {
    name: "clinic_waitlist_time_available", category: "UTILITY", industry: "clinic",
    en: { title: "Clinic waitlist time available", body: "A clinic appointment is available on {{1}} for your waitlist request {{2}}. Reply to ask our team to confirm the slot." },
    hi: { title: "क्लिनिक की प्रतीक्षा सूची में समय उपलब्ध", body: "प्रतीक्षा सूची अनुरोध {{1}} के लिए {{2}} को क्लिनिक में समय उपलब्ध है। स्लॉट की पुष्टि का अनुरोध करने के लिए जवाब दें।" },
    samples: [["Tuesday at 9 AM", "CWL-241"], ["CWL-241", "मंगलवार सुबह 9 बजे"]],
  },
  {
    name: "clinic_bill_ready", category: "UTILITY", industry: "clinic",
    en: { title: "Clinic bill ready", body: "Your clinic bill for visit {{1}} is ready. Sign in to your patient portal to view the invoice." },
    hi: { title: "क्लिनिक बिल तैयार है", body: "विज़िट {{1}} का क्लिनिक बिल तैयार है। बिल देखने के लिए अपने मरीज़ पोर्टल में साइन इन करें।" },
    samples: ["CL-381"],
  },
  {
    name: "clinic_appointment_cancelled", category: "UTILITY", industry: "clinic",
    en: { title: "Clinic visit cancelled", body: "Clinic appointment {{1}} for {{2}} was cancelled as requested. Reply if you would like to arrange a new time." },
    hi: { title: "क्लिनिक अपॉइंटमेंट रद्द हुई", body: "आपके अनुरोध पर {{1}} की क्लिनिक अपॉइंटमेंट {{2}} रद्द कर दी गई है। नया समय तय करने के लिए जवाब दें।" },
    samples: [["CL-418", "19 नवंबर"], ["19 November", "CL-418"]],
  },
  {
    name: "clinic_portal_form_reminder", category: "UTILITY", industry: "clinic",
    en: { title: "Clinic intake form reminder", body: "Please complete the intake form in your patient portal before appointment {{1}}. Contact our reception team if you need help signing in." },
    hi: { title: "क्लिनिक फ़ॉर्म भरने की याद", body: "अपॉइंटमेंट {{1}} से पहले अपने मरीज़ पोर्टल में जानकारी वाला फ़ॉर्म भर दें। साइन इन में मदद चाहिए तो रिसेप्शन से संपर्क करें।" },
    samples: ["CL-558"],
  },
  {
    name: "course_enrollment_confirmation", category: "UTILITY", industry: "education",
    en: { title: "Course enrollment confirmed", body: "Your enrollment for {{1}} is confirmed under reference {{2}}. View the welcome information in your student portal." },
    hi: { title: "पाठ्यक्रम में नामांकन की पुष्टि", body: "नमस्ते। {{1}} के लिए आपका नामांकन {{2}} नंबर से पक्का हो गया है। शुरुआती जानकारी अपने छात्र पोर्टल में देखें।" },
    samples: [["Spoken English", "स्पोकन इंग्लिश"], "ENR-194"],
  },
  {
    name: "class_venue_change", category: "UTILITY", industry: "education",
    en: { title: "Class venue changed", body: "Your {{1}} class on {{2}} will take place in {{3}}. The class time stays the same." },
    hi: { title: "कक्षा का स्थान बदला", body: "नमस्ते। {{1}} की आपकी {{2}} कक्षा अब {{3}} में होगी। कक्षा का समय वही रहेगा।" },
    samples: [["design fundamentals", "21 नवंबर"], ["21 November", "डिज़ाइन की बुनियादी बातें"], ["Room B12", "कमरा B12"]],
  },
  {
    name: "assignment_deadline_reminder", category: "UTILITY", industry: "education",
    en: { title: "Assignment deadline reminder", body: "Your {{1}} assignment is due on {{2}}. Submit it through the course portal before the deadline." },
    hi: { title: "असाइनमेंट जमा करने की याद", body: "नमस्ते। {{1}} का असाइनमेंट {{2}} तक जमा करना है। समय सीमा से पहले इसे पाठ्यक्रम पोर्टल पर भेजें।" },
    samples: [["Foundations of Writing", "लेखन की बुनियाद"], ["24 November at 6 PM", "24 नवंबर, शाम 6 बजे"]],
  },
  {
    name: "course_certificate_available", category: "UTILITY", industry: "education",
    en: { title: "Course certificate available", body: "Your certificate for {{1}} is ready. Open your student portal and choose Certificates to download it." },
    hi: { title: "पाठ्यक्रम का प्रमाणपत्र उपलब्ध", body: "नमस्ते। {{1}} का आपका प्रमाणपत्र तैयार है। छात्र पोर्टल में प्रमाणपत्र अनुभाग खोलकर उसे डाउनलोड करें।" },
    samples: [["Data Analysis Basics", "डेटा विश्लेषण की बुनियाद"]],
  },
  {
    name: "new_course_intake_invite", category: "MARKETING", industry: "education",
    en: { title: "New course intake", body: "Enrollment is open for our {{1}} course starting {{2}}. Reply for the syllabus, class times, and fees." },
    hi: { title: "नए पाठ्यक्रम में प्रवेश शुरू", body: "नमस्ते। {{1}} से शुरू होने वाले हमारे {{2}} पाठ्यक्रम में प्रवेश खुले हैं। सिलेबस, समय और शुल्क के लिए जवाब दें।" },
    samples: [["weekend coding", "7 दिसंबर"], ["7 December", "वीकेंड कोडिंग"]],
  },
  {
    name: "open_house_demo_class", category: "MARKETING", industry: "education",
    en: { title: "Demo class invitation", body: "We're hosting a demo class on {{1}} for anyone interested in {{2}}. Reply to ask about a place." },
    hi: { title: "डेमो कक्षा का आमंत्रण", body: "नमस्ते। {{1}} में रुचि रखने वालों के लिए {{2}} को डेमो कक्षा रखी गई है। जगह की जानकारी के लिए जवाब दें।" },
    samples: [["23 November", "बोलचाल की फ़्रेंच"], ["spoken French", "23 नवंबर"]],
  },
  {
    name: "restaurant_reservation_waitlist", category: "UTILITY", industry: "restaurant",
    en: { title: "Restaurant waitlist update", body: "Your table request {{1}} for {{2}} is still on our waitlist. We will confirm here when a table becomes available." },
    hi: { title: "रेस्तराँ प्रतीक्षा सूची की जानकारी", body: "नमस्ते। {{1}} के लिए आपका टेबल अनुरोध {{2}} अभी प्रतीक्षा सूची में है। टेबल उपलब्ध होने पर यहीं पुष्टि करेंगे।" },
    samples: [["TB-189", "शनिवार रात 8 बजे"], ["Saturday at 8 PM", "TB-189"]],
  },
  {
    name: "restaurant_table_ready", category: "UTILITY", industry: "restaurant",
    en: { title: "Your table is ready", body: "Your table for booking {{1}} is ready. Please check in with the host within {{2}} minutes." },
    hi: { title: "आपकी टेबल तैयार है", body: "बुकिंग {{1}} के लिए आपकी टेबल तैयार है। कृपया {{2}} मिनट के भीतर रिसेप्शन पर पहुँचें।" },
    samples: ["TB-189", "10"],
  },
  {
    name: "restaurant_order_delay", category: "UTILITY", industry: "restaurant",
    en: { title: "Food order running late", body: "Your food order {{1}} is taking longer than expected. The updated pickup time is {{2}}. Thank you for your patience." },
    hi: { title: "खाने के ऑर्डर में देरी", body: "आपके खाने के ऑर्डर {{1}} में उम्मीद से ज़्यादा समय लग रहा है। अब इसे लेने का समय {{2}} है। इंतज़ार के लिए धन्यवाद।" },
    samples: ["FOOD-63", ["8:20 PM", "रात 8:20 बजे"]],
  },
  {
    name: "restaurant_weekend_brunch", category: "MARKETING", industry: "restaurant",
    en: { title: "Weekend brunch invitation", body: "Our weekend brunch starts at {{1}} this {{2}}. Reply to ask about the menu or book a table." },
    hi: { title: "वीकेंड ब्रंच का आमंत्रण", body: "इस {{1}} को हमारा वीकेंड ब्रंच {{2}} से शुरू होगा। मेनू जानने या टेबल बुक करने के लिए जवाब दें।" },
    samples: [["11 AM", "रविवार"], ["Sunday", "सुबह 11 बजे"]],
  },
  {
    name: "restaurant_catering_quote_ready", category: "UTILITY", industry: "restaurant",
    en: { title: "Requested catering quote ready", body: "The quote for your catering request {{1}} is ready. Reply to review the menu, pricing, or pickup arrangements with our team." },
    hi: { title: "कैटरिंग का माँगा गया कोटेशन तैयार", body: "कैटरिंग अनुरोध {{1}} का कोटेशन तैयार है। मेनू, कीमत या सामान लेने की व्यवस्था पर टीम से बात करने के लिए जवाब दें।" },
    samples: ["CAT-612"],
  },
  {
    name: "travel_checkin_opens", category: "UTILITY", industry: "travel",
    en: { title: "Travel check-in is open", body: "Check-in for booking {{1}} is now open. Use the traveler portal before {{2}} to complete it." },
    hi: { title: "यात्रा के लिए चेक-इन खुला", body: "बुकिंग {{1}} के लिए चेक-इन खुल गया है। इसे {{2}} से पहले यात्रा पोर्टल पर पूरा करें।" },
    samples: ["TR-9720", ["9 PM today", "आज रात 9 बजे"]],
  },
  {
    name: "hotel_arrival_instructions", category: "UTILITY", industry: "travel",
    en: { title: "Hotel arrival instructions", body: "For hotel booking {{1}}, check-in starts at {{2}}. If you expect to arrive after the front desk closes, reply so we can help." },
    hi: { title: "होटल पहुँचने की जानकारी", body: "होटल बुकिंग {{1}} के लिए चेक-इन {{2}} से है। रिसेप्शन बंद होने के बाद पहुँचने वाले हों, तो मदद के लिए जवाब दें।" },
    samples: ["HT-481", ["2 PM", "दोपहर 2 बजे"]],
  },
  {
    name: "travel_departure_point_changed", category: "UTILITY", industry: "travel",
    en: { title: "Departure point changed", body: "The departure point for your booking {{1}} has changed to {{2}}. The departure time stays the same." },
    hi: { title: "यात्रा का प्रस्थान स्थान बदला", body: "बुकिंग {{1}} का नया प्रस्थान स्थान {{2}} है। प्रस्थान का समय वही रहेगा।" },
    samples: ["TR-127", ["Gate 4, East Terminal", "गेट 4, पूर्वी टर्मिनल"]],
  },
  {
    name: "travel_transfer_driver_arrived", category: "UTILITY", industry: "travel",
    en: { title: "Transfer driver has arrived", body: "The driver for transfer booking {{1}} has arrived at {{2}}. Verify the vehicle details in your booking before boarding." },
    hi: { title: "ट्रांसफ़र की गाड़ी पहुँच गई", body: "ट्रांसफ़र बुकिंग {{1}} की गाड़ी {{2}} पर पहुँच गई है। बैठने से पहले अपनी बुकिंग में गाड़ी की जानकारी जाँच लें।" },
    samples: ["TX-550", ["the airport arrivals pickup area", "एयरपोर्ट के आगमन पिकअप क्षेत्र"]],
  },
  {
    name: "hotel_offseason_offer", category: "MARKETING", industry: "travel",
    en: { title: "Off-season hotel offer", body: "Save {{1}} on eligible stays booked before {{2}}. Reply for available dates and the offer terms." },
    hi: { title: "होटल के ऑफ़-सीज़न का ऑफ़र", body: "नमस्ते। {{1}} से पहले बुक किए गए चुनिंदा ठहराव पर {{2}} की बचत करें। उपलब्ध तारीख़ें और ऑफ़र की शर्तें जानने के लिए जवाब दें।" },
    samples: [["20%", "5 दिसंबर"], ["5 December", "20%"]],
  },
  {
    name: "property_viewing_rescheduled", category: "UTILITY", industry: "realEstate",
    en: { title: "Property viewing rescheduled", body: "Your viewing for property {{1}} is now scheduled for {{2}}. Reply if this time does not work for you." },
    hi: { title: "प्रॉपर्टी देखने का समय बदला", body: "प्रॉपर्टी {{1}} देखने का नया समय {{2}} है। यह समय ठीक न हो तो जवाब दें।" },
    samples: ["PROP-103", ["Sunday at noon", "रविवार दोपहर 12 बजे"]],
  },
  {
    name: "property_application_received", category: "UTILITY", industry: "realEstate",
    en: { title: "Property application received", body: "We received your application {{1}} for property {{2}}. We will update you after our team reviews it." },
    hi: { title: "प्रॉपर्टी का आवेदन मिला", body: "प्रॉपर्टी {{1}} के लिए आपका आवेदन {{2}} मिल गया है। टीम की समीक्षा के बाद आपको जानकारी देंगे।" },
    samples: [["APP-611", "PROP-103"], ["PROP-103", "APP-611"]],
  },
  {
    name: "property_lease_document_ready", category: "UTILITY", industry: "realEstate",
    en: { title: "Lease documents ready", body: "The lease documents for application {{1}} are available in your resident portal. Sign in to review them." },
    hi: { title: "लीज़ के दस्तावेज़ तैयार", body: "आवेदन {{1}} के लीज़ दस्तावेज़ निवासी पोर्टल में उपलब्ध हैं। उन्हें देखने के लिए साइन इन करें।" },
    samples: ["APP-611"],
  },
  {
    name: "property_maintenance_visit", category: "UTILITY", industry: "realEstate",
    en: { title: "Property maintenance visit booked", body: "The maintenance visit for request {{1}} is booked for {{2}}. Reply to update the visit instructions." },
    hi: { title: "रखरखाव के लिए विज़िट तय", body: "अनुरोध {{1}} के लिए रखरखाव की विज़िट {{2}} पर तय है। विज़िट के निर्देश बदलने हों तो जवाब दें।" },
    samples: ["MNT-128", ["Friday between 2 and 4 PM", "शुक्रवार दोपहर 2 से 4 बजे के बीच"]],
  },
  {
    name: "property_open_house_invitation", category: "MARKETING", industry: "realEstate",
    en: { title: "Property open house invitation", body: "Visit our open house in {{1}} on {{2}}. Reply to request the address and available viewing times." },
    hi: { title: "प्रॉपर्टी ओपन हाउस का आमंत्रण", body: "नमस्ते। {{1}} में हमारा ओपन हाउस {{2}} को है। पता और प्रॉपर्टी देखने का समय जानने के लिए जवाब दें।" },
    samples: [["Whitefield", "व्हाइटफ़ील्ड"], ["23 November", "23 नवंबर"]],
  },
  {
    name: "finance_beneficiary_update", category: "UTILITY", industry: "finance",
    en: { title: "Payee details updated", body: "A payee ending in {{1}} was updated on your account. Sign in to review the change or contact support if you did not request it." },
    hi: { title: "भुगतान पाने वाले की जानकारी बदली", body: "आपके खाते में अंतिम अंक {{1}} वाले प्राप्तकर्ता की जानकारी बदली गई है। बदलाव देखने के लिए साइन इन करें या मदद के लिए संपर्क करें।" },
    samples: ["6208"],
  },
  {
    name: "finance_autopay_updated", category: "UTILITY", industry: "finance",
    en: { title: "Automatic payment setting updated", body: "The automatic payment setting on account ending in {{1}} was updated on {{2}}. If you did not request this, contact support." },
    hi: { title: "ऑटो-पे की सेटिंग बदली गई", body: "अंतिम अंक {{1}} वाले खाते की ऑटो-पे सेटिंग {{2}} को बदली गई। अगर आपने यह बदलाव नहीं किया, तो सहायता टीम से संपर्क करें।" },
    samples: ["8342", ["18 November", "18 नवंबर"]],
  },
  {
    name: "finance_reversal_confirmed", category: "UTILITY", industry: "finance",
    en: { title: "Transaction reversal confirmed", body: "The reversal for transaction {{1}} has been confirmed. Sign in to your account to view the updated activity." },
    hi: { title: "लेन-देन वापस होने की पुष्टि", body: "लेन-देन {{1}} वापस हो गया है। नई गतिविधि देखने के लिए अपने खाते में साइन इन करें।" },
    samples: ["TX-71403"],
  },
  {
    name: "finance_dispute_update", category: "UTILITY", industry: "finance",
    en: { title: "Dispute update available", body: "There is an update on your dispute {{1}}. Sign in to your account and open the case details to read it." },
    hi: { title: "विवाद पर नई जानकारी उपलब्ध", body: "आपके विवाद {{1}} पर नई जानकारी उपलब्ध है। इसे पढ़ने के लिए खाते में साइन इन करके केस खोलें।" },
    samples: ["DSP-492"],
  },
  {
    name: "finance_payment_posted", category: "UTILITY", industry: "finance",
    en: { title: "Payment posted to account", body: "Your payment with reference {{1}} was posted on {{2}}. Open your account activity to view the receipt." },
    hi: { title: "खाते में भुगतान दर्ज हुआ", body: "संदर्भ {{1}} वाला आपका भुगतान {{2}} को दर्ज हो गया है। रसीद देखने के लिए खाते की गतिविधि खोलें।" },
    samples: ["PAY-68109", ["20 November", "20 नवंबर"]],
  },
  {
    name: "event_ticket_reissued", category: "UTILITY", industry: "events",
    en: { title: "Event ticket reissued", body: "Your ticket for booking {{1}} has been reissued. Open the ticket portal to download the updated ticket before the event." },
    hi: { title: "इवेंट टिकट फिर जारी हुआ", body: "बुकिंग {{1}} का टिकट दोबारा जारी किया गया है। इवेंट से पहले टिकट पोर्टल से नया टिकट डाउनलोड करें।" },
    samples: ["EV-4791"],
  },
  {
    name: "event_gate_updated", category: "UTILITY", industry: "events",
    en: { title: "Event entrance changed", body: "For event booking {{1}}, please use {{2}} for entry. Your ticket and event time stay the same." },
    hi: { title: "इवेंट का प्रवेश द्वार बदला", body: "इवेंट बुकिंग {{1}} के लिए {{2}} से प्रवेश करें। टिकट और इवेंट का समय वही है।" },
    samples: ["EV-4791", ["Gate C", "गेट C"]],
  },
  {
    name: "event_workshop_materials_ready", category: "UTILITY", industry: "events",
    en: { title: "Workshop materials ready", body: "The materials for workshop registration {{1}} are ready. Open your registration email to download them before the session." },
    hi: { title: "वर्कशॉप की सामग्री तैयार", body: "वर्कशॉप पंजीकरण {{1}} की सामग्री तैयार है। सत्र से पहले पंजीकरण ईमेल खोलकर इसे डाउनलोड करें।" },
    samples: ["WS-270"],
  },
  {
    name: "event_early_booking_offer", category: "MARKETING", industry: "events",
    en: { title: "Early booking offer", body: "Early booking for {{1}} is open until {{2}}. Reply for ticket prices, timings, and event details." },
    hi: { title: "इवेंट की शुरुआती बुकिंग का ऑफ़र", body: "नमस्ते। {{1}} की शुरुआती बुकिंग {{2}} तक खुली है। टिकट की कीमत, समय और इवेंट की जानकारी के लिए जवाब दें।" },
    samples: [["the winter makers fair", "विंटर मेकर्स मेला"], ["30 November", "30 नवंबर"]],
  },
  {
    name: "event_waitlist_ticket_available", category: "UTILITY", industry: "events",
    en: { title: "Event waitlist ticket available", body: "A ticket is available for your waitlist request {{1}}. Sign in to the event portal by {{2}} to claim it." },
    hi: { title: "प्रतीक्षा सूची का टिकट उपलब्ध", body: "प्रतीक्षा सूची अनुरोध {{1}} के लिए टिकट उपलब्ध है। उसे लेने के लिए {{2}} तक इवेंट पोर्टल में साइन इन करें।" },
    samples: ["EWL-284", ["6 PM tomorrow", "कल शाम 6 बजे"]],
  },
  {
    name: "service_technician_en_route", category: "UTILITY", industry: "services",
    en: { title: "Technician is on the way", body: "The technician for service request {{1}} is on the way and expects to arrive around {{2}}. Reply to update access instructions." },
    hi: { title: "टेक्नीशियन रास्ते में हैं", body: "सेवा अनुरोध {{1}} के टेक्नीशियन रास्ते में हैं और लगभग {{2}} तक पहुँचेंगे। अंदर आने के निर्देश बदलने हों तो जवाब दें।" },
    samples: ["SVC-318", ["3:20 PM", "दोपहर 3:20 बजे"]],
  },
  {
    name: "service_replacement_part_arrived", category: "UTILITY", industry: "services",
    en: { title: "Replacement part arrived", body: "The replacement part for service request {{1}} has arrived. Reply to arrange the installation visit." },
    hi: { title: "बदलने वाला पुर्जा आ गया", body: "सेवा अनुरोध {{1}} के लिए बदलने वाला पुर्जा आ गया है। उसे लगाने की विज़िट तय करने के लिए जवाब दें।" },
    samples: ["SVC-815"],
  },
  {
    name: "service_contract_expiry", category: "UTILITY", industry: "services",
    en: { title: "Maintenance contract expiry", body: "Maintenance contract {{1}} for your equipment expires on {{2}}. Reply if you would like a copy of the current agreement." },
    hi: { title: "रखरखाव अनुबंध समाप्त होने की सूचना", body: "आपके उपकरण का रखरखाव अनुबंध {{1}} की अवधि {{2}} को पूरी होगी। मौजूदा अनुबंध की प्रति चाहिए तो जवाब दें।" },
    samples: ["AMC-311", ["30 November", "30 नवंबर"]],
  },
  {
    name: "service_invoice_available", category: "UTILITY", industry: "services",
    en: { title: "Service invoice ready", body: "Invoice {{1}} for completed service request {{2}} is ready. Reply if you need a copy or help reviewing the charges." },
    hi: { title: "सेवा का बिल तैयार", body: "पूरे हुए सेवा अनुरोध {{1}} का बिल {{2}} तैयार है। बिल की प्रति या शुल्क समझने में मदद चाहिए तो जवाब दें।" },
    samples: [["INV-780", "SVC-318"], ["SVC-318", "INV-780"]],
  },
  {
    name: "service_seasonal_booking_offer", category: "MARKETING", industry: "services",
    en: { title: "Seasonal service offer", body: "Book a {{1}} service by {{2}} and save {{3}} on eligible visits. Reply for service areas and offer details." },
    hi: { title: "मौसमी सेवा पर ऑफ़र", body: "हमारी {{1}} सेवा के लिए {{2}} तक बुकिंग करें और चुनिंदा विज़िट पर {{3}} की बचत करें। सेवा क्षेत्रों और ऑफ़र की जानकारी के लिए जवाब दें।" },
    samples: [["home maintenance", "घर का रखरखाव"], ["15 December", "15 दिसंबर"], "10%"],
  },
  {
    name: "store_order_cancelled", category: "UTILITY", industry: "ecommerce",
    en: { title: "Online order cancelled", body: "We cancelled order {{1}} as requested. Open your order status page for the latest payment and refund information." },
    hi: { title: "ऑनलाइन ऑर्डर रद्द हुआ", body: "आपके अनुरोध पर ऑर्डर {{1}} रद्द कर दिया गया है। भुगतान और रिफ़ंड की नई जानकारी ऑर्डर स्थिति पेज पर देखें।" },
    samples: ["#1583"],
  },
  {
    name: "store_fulfillment_delay", category: "UTILITY", industry: "ecommerce",
    en: { title: "Online order shipping delay", body: "Order {{1}} will ship later than expected. Our current estimate is {{2}}. Your order status page will show tracking after dispatch." },
    hi: { title: "ऑनलाइन ऑर्डर भेजने में देरी", body: "ऑर्डर {{1}} उम्मीद से देर से भेजा जाएगा। नई अनुमानित तारीख़ {{2}} है। सामान भेजने के बाद ट्रैकिंग ऑर्डर स्थिति पेज पर दिखेगी।" },
    samples: ["#1583", ["28 November", "28 नवंबर"]],
  },
  {
    name: "store_return_label_ready", category: "UTILITY", industry: "ecommerce",
    en: { title: "Store return label ready", body: "The return label for order {{1}} is ready. Open your return request {{2}} in your store account to download it." },
    hi: { title: "स्टोर का रिटर्न लेबल तैयार", body: "ऑर्डर {{1}} का रिटर्न लेबल तैयार है। इसे डाउनलोड करने के लिए स्टोर खाते में रिटर्न अनुरोध {{2}} खोलें।" },
    samples: ["#1711", "RET-295"],
  },
  {
    name: "store_saved_checkout_followup", category: "MARKETING", industry: "ecommerce",
    en: { title: "Saved checkout follow-up", body: "You left items in your checkout at {{1}}. Reply for help with sizing, shipping, or completing your purchase." },
    hi: { title: "अधूरे चेकआउट की याद", body: "नमस्ते। {{1}} पर आपका चेकआउट अधूरा है। आकार, डिलीवरी या खरीदारी पूरी करने में मदद चाहिए तो जवाब दें।" },
    samples: [["Example Store", "उदाहरण स्टोर"]],
  },
];

const authenticationVersions = [
  { name: "account_sign_in_code", industry: "general", titles: ["Account sign-in code", "खाते में साइन इन करने का कोड", "ખાતામાં સાઇન ઇન કરવાનો કોડ"], expiry: 5 },
  { name: "account_recovery_code", industry: "general", titles: ["Account recovery code", "खाता वापस पाने का कोड"], expiry: 10 },
  { name: "shopper_registration_code", industry: "ecommerce", titles: ["New shopper verification code", "नए खरीदार की पुष्टि का कोड"], expiry: 15 },
  { name: "payment_confirmation_code", industry: "finance", titles: ["Payment confirmation code", "भुगतान की पुष्टि का कोड"], expiry: 3 },
] as const;

const authenticationLanguages = [
  { code: "en_US", body: "{{1}} is your verification code. For your security, do not share this code.", expiry: (minutes: number) => `This code expires in ${minutes} minutes.`, buttonText: "Copy code" },
  { code: "hi", body: "आपका सत्यापन कोड {{1}} है। अपनी सुरक्षा के लिए यह कोड किसी के साथ साझा न करें।", expiry: (minutes: number) => `यह कोड ${minutes} मिनट में समाप्त होगा।`, buttonText: "कोड कॉपी करें" },
  { code: "gu", body: "તમારો ચકાસણી કોડ {{1}} છે. તમારી સુરક્ષા માટે આ કોડ કોઈની સાથે શેર કરશો નહીં.", expiry: (minutes: number) => `આ કોડ ${minutes} મિનિટમાં સમાપ્ત થશે.`, buttonText: "કોડ કૉપી કરો" },
] as const;

function templateIdentity(name: string, language: TemplateStarter["language"]) {
  const id = name.replaceAll("_", "-");
  return language === "en_US" ? { id, name } : { id: `${id}-${language}`, name: `${name}_${language}` };
}

export const industryTemplateStarters: TemplateStarter[] = [
  ...pairs.flatMap(({ name, category, industry, en, hi, samples }) => [
    {
      ...templateIdentity(name, "en_US"), category, industry, language: "en_US" as const, ...en,
      samples: Object.fromEntries(samples.map((sample, index) => [index + 1, typeof sample === "string" ? sample : sample[0]])),
    },
    {
      ...templateIdentity(name, "hi"), category, industry, language: "hi" as const, ...hi,
      samples: Object.fromEntries(samples.map((sample, index) => [index + 1, typeof sample === "string" ? sample : sample[1]])),
    },
  ]),
  ...authenticationVersions.flatMap(({ name, industry, titles, expiry }) =>
    titles.map((title, index): TemplateStarter => {
      const { code, body, expiry: expiryText, buttonText } = authenticationLanguages[index];
      return {
        ...templateIdentity(name, code), category: "AUTHENTICATION", language: code, industry, title, body,
        footer: expiryText(expiry),
        samples: { 1: "482931" },
        authentication: { addSecurityRecommendation: true, codeExpirationMinutes: expiry, buttonText },
      };
    })),
];
