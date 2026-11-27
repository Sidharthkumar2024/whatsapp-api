import { PublicCmsPage } from "../../src/components/marketing/PublicCmsPage";
import { customerPortalHref } from "../../src/lib/portalLinks";
import { publicPageMetadata } from "../../src/lib/publicSeo";

export const metadata = publicPageMetadata("/contact-us", "Contact Nexa Flow", "Contact Nexadly about Nexa Flow business messaging, customer accounts, partner plans and implementation requirements.");

const salesWhatsApp = (process.env.NEXT_PUBLIC_SALES_WHATSAPP ?? "").replace(/\D/g, "");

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
        { label: "Open customer support", href: customerPortalHref("/dashboard/support") },
        ...(/^[1-9]\d{7,14}$/.test(salesWhatsApp) ? [{ label: "Chat with sales on WhatsApp", href: `https://wa.me/${salesWhatsApp}` }] : []),
      ]}
    />
  );
}
