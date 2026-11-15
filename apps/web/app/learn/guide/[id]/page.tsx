import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LEARN_GUIDES } from "../../guides";
import { LearnGuideArticle } from "../../LearnGuideArticle";

type PageProps = { params: Promise<{ id: string }> };

export function generateStaticParams() {
  return LEARN_GUIDES.map(guide => ({ id: guide.id }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const guide = LEARN_GUIDES.find(item => item.id === id);
  return guide ? { title: guide.title, description: guide.summary } : {};
}

export default async function LearnGuidePage({ params }: PageProps) {
  const { id } = await params;
  const guide = LEARN_GUIDES.find(item => item.id === id);
  if (!guide) notFound();
  return <LearnGuideArticle guide={guide} />;
}
