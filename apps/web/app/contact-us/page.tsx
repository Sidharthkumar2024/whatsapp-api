import { PublicCmsPage } from "../../src/components/marketing/PublicCmsPage";

export default function ContactUsPage() {
  return (
    <PublicCmsPage
      type="PAGE"
      slug="contact-us"
      fallbackTitle="Contact Us"
      fallbackExcerpt="Talk to sales, onboarding, or technical support."
      fallbackBody={"Sales and demos\nUse the Book a demo option to discuss plans, onboarding, and white-label requirements.\n\nCustomer support\nSign in to your workspace and open Support for account-specific assistance.\n\nSecurity and privacy\nReport privacy or security concerns through the support channel. A SuperAdmin can publish the company email, phone number, office address, and support hours from Website & legal pages."}
    />
  );
}
