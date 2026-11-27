import type { Metadata } from "next";
import { PublicCmsPage } from "../../src/components/marketing/PublicCmsPage";
import { LEGAL_OPERATOR, PRODUCT_NAME } from "../../src/lib/brand";
import { publicPageMetadata } from "../../src/lib/publicSeo";

export const metadata: Metadata = publicPageMetadata("/privacy-policy", "Privacy Policy", "How Nexadly Technologies Private Limited handles Nexa Flow business account, contact, messaging, billing and diagnostic data.");

const fallbackBody = [
  "Last updated: August 2026",
  `${PRODUCT_NAME} is operated by ${LEGAL_OPERATOR}. We process account, contact, messaging, billing, and diagnostic data only to provide and secure the service. Data is scoped to each business account, access is role-controlled, and sensitive provider credentials are encrypted.`,
  "For privacy requests, data export, correction, or deletion, contact your account administrator or the support address published on our Contact Us page.",
].join("\n\n");

export default function PrivacyPolicyPage() {
  return (
    <PublicCmsPage
      type="LEGAL"
      slug="privacy-policy"
      fallbackTitle="Privacy Policy"
      fallbackExcerpt={`How ${PRODUCT_NAME} protects customer, conversation, and account data.`}
      fallbackBody={fallbackBody}
    />
  );
}
