import { PublicCmsPage } from "../../src/components/marketing/PublicCmsPage";
import { customerPortalHref } from "../../src/lib/portalLinks";
import { publicPageMetadata } from "../../src/lib/publicSeo";
import { COMPANY_SALES_PHONE, COMPANY_SALES_PHONE_DISPLAY, COMPANY_SALES_WHATSAPP_URL, COMPANY_SUPPORT_PHONE, COMPANY_SUPPORT_PHONE_DISPLAY, COMPANY_SUPPORT_WHATSAPP_URL } from "../../src/lib/brand";

export const metadata = publicPageMetadata("/contact-us", "Contact Nexadly sales and support", "Contact Nexadly about Nexadly business messaging, customer accounts, partner plans and implementation requirements.");

export default function ContactUsPage() {
  return (
    <PublicCmsPage
      type="PAGE"
      slug="contact-us"
      fallbackTitle="Contact Us"
      fallbackExcerpt="Talk to sales, onboarding, or technical support."
      fallbackBody={"Sales and demos\nEmail hello@nexadly.com to discuss plans, see a product walkthrough or plan your onboarding. Include your business name and the workflows you need.\n\nCustomer support\nOpen Support in your account for help with your business account, payment or connected number.\n\nSecurity and privacy\nEmail hello@nexadly.com with your business name and a description of your request."}
      actions={[
        { label: "Email sales and demos", href: "mailto:hello@nexadly.com?subject=Nexa%20Flow%20sales%20and%20demo%20enquiry" },
        { label: `Call sales and support ${COMPANY_SALES_PHONE_DISPLAY}`, href: `tel:${COMPANY_SALES_PHONE}` },
        { label: "Sales and support on WhatsApp", href: COMPANY_SALES_WHATSAPP_URL },
        { label: "Open customer support", href: customerPortalHref("/dashboard/support") },
        { label: "Product support on WhatsApp", href: COMPANY_SUPPORT_WHATSAPP_URL },
        { label: `Call product support ${COMPANY_SUPPORT_PHONE_DISPLAY}`, href: `tel:${COMPANY_SUPPORT_PHONE}` },
      ]}
    />
  );
}
