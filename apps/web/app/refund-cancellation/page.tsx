import { PublicCmsPage } from "../../src/components/marketing/PublicCmsPage";
import { PUBLIC_POLICIES } from "../../src/lib/publicPolicies";
import { publicPageMetadata } from "../../src/lib/publicSeo";

const policy = PUBLIC_POLICIES.refunds;
export const metadata = publicPageMetadata("/refund-cancellation", policy.title, policy.excerpt);

export default function PolicyPage() {
  return <PublicCmsPage type="LEGAL" slug={policy.slug} fallbackTitle={policy.title} fallbackExcerpt={policy.excerpt} fallbackBody={policy.body} actions={[
    { label: "Contact Nexa Flow", href: "/contact-us" },
    { label: "Email privacy and support", href: "mailto:hello@nexadly.com" },
    { label: "Data deletion instructions", href: "/data-deletion" },
  ]} />;
}
