import { PublicCmsPage } from "../../src/components/marketing/PublicCmsPage";

export default function PrivacyPolicyPage() {
  return (
    <PublicCmsPage
      type="LEGAL"
      slug="privacy-policy"
      fallbackTitle="Privacy Policy"
      fallbackExcerpt="How NexaFlow AI protects customer, conversation, and account data."
      fallbackBody={"Last updated: August 2026\n\nNexaFlow AI processes account, contact, messaging, billing, and diagnostic data only to provide and secure the service. Workspace data is tenant-scoped, access is role-controlled, and sensitive provider credentials are encrypted.\n\nFor privacy requests, data export, correction, or deletion, contact your NexaFlow administrator or the support address published on our Contact Us page. A SuperAdmin can replace this notice from Website & legal pages before launch."}
    />
  );
}
