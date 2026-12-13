import type { Metadata } from "next";
import { FeaturePreviewWorkspace } from "../../src/components/FeaturePreviewWorkspace";

export const metadata: Metadata = { title: "Feature previews", robots: { index: false, follow: false } };

export default function FeaturePreviewPage() {
  return <FeaturePreviewWorkspace />;
}
