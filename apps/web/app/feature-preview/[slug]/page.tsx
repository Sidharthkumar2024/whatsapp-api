import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FeaturePreviewWorkspace } from "../../../src/components/FeaturePreviewWorkspace";
import { FEATURE_DISCOVERY, featureDiscovery } from "../../../src/lib/featureDiscovery";

export const metadata: Metadata = { title: "Feature preview", robots: { index: false, follow: false } };

export function generateStaticParams() {
  return FEATURE_DISCOVERY.map(({ slug }) => ({ slug }));
}

export default async function FeaturePreviewPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!featureDiscovery(slug)) notFound();
  return <FeaturePreviewWorkspace slug={slug} />;
}
