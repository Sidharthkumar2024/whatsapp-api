import { PublicCmsPage } from "../../src/components/marketing/PublicCmsPage";
import { PLATFORM_SUPPORT_EMAIL } from "../../src/lib/brand";

export default function ContactUsPage() {
  return (
    <PublicCmsPage
      type="PAGE"
      slug="contact-us"
      fallbackTitle="Contact Us"
      fallbackExcerpt="Contact Nexadly for product questions, onboarding, and technical support."
      fallbackBody="For help with a specific workspace, sign in and open Support to create a ticket and follow replies."
      supportEmail={PLATFORM_SUPPORT_EMAIL}
    />
  );
}
