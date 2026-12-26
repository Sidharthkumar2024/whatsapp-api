import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LEARN_GUIDES } from "../../guides";
import { LearnGuideArticle } from "../../LearnGuideArticle";
import { PublicBreadcrumbs, PublicVideo } from "../../../../src/components/marketing/PublicStructuredData";
import { publicPageMetadata } from "../../../../src/lib/publicSeo";
import { LESSON_VIDEOS } from "../../lessonVideos";

type PageProps = { params: Promise<{ id: string }> };

export function generateStaticParams() {
  return LEARN_GUIDES.map(guide => ({ id: guide.id }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const guide = LEARN_GUIDES.find(item => item.id === id);
  if (!guide) return {};
  // A short summary also says who the guide is for, so the search result is not one thin line.
  const partner = id.startsWith("partner-") || id.startsWith("white-label");
  const description = guide.summary.length < 90 ? `${guide.summary} A step-by-step Nexadly guide for ${partner ? "partners" : "business teams"}.` : guide.summary;
  return publicPageMetadata(`/learn/guide/${id}`, guide.title, description);
}

export default async function LearnGuidePage({ params }: PageProps) {
  const { id } = await params;
  const guide = LEARN_GUIDES.find(item => item.id === id);
  if (!guide) notFound();
  const film = LESSON_VIDEOS.find(item => item.guideId === id);
  return <>
    <PublicBreadcrumbs items={[{ label: "Home", path: "/" }, { label: "Learn", path: "/learn" }, { label: guide.title, path: `/learn/guide/${id}` }]} />
    {film && <PublicVideo name={film.title} description={guide.summary} path={`/demos/learn/${film.id}`} poster={`/demos/learn/${film.id}.jpg`} seconds={film.seconds} uploaded="2026-12-25T00:00:00+05:30" />}
    <LearnGuideArticle guide={guide} />
  </>;
}
