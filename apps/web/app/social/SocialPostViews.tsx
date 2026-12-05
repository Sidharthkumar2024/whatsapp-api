"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { loadSocialPostImage } from "../../src/lib/api";

export interface SocialPost {
  id: string; title?: string | null; format?: "FEED" | "VIDEO"; captionPreview: string;
  locationId?: string | null; mediaCount: number; targetCount: number;
  targets?: Array<{ id: string; platform: string; handle?: string; status?: string }>;
  scheduledAt: string | null; status: string; updatedAt?: string; editable?: boolean;
  mediaPreviewUrl?: string | null; publishingUncertain?: boolean;
}
export interface SocialPostDetail extends SocialPost {
  caption: string; mediaUrls: string[]; targetAccountIds: string[];
  youtubeOptions?: { privacyStatus: "public" | "unlisted" | "private"; madeForKids: boolean; categoryId: string } | null;
  commentTargets?: Array<{ platform: string; providerPostId: string }>;
}
const panel = "rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)]";
const labels: Record<string, string> = { FACEBOOK: "Facebook", INSTAGRAM: "Instagram", LINKEDIN: "LinkedIn", YOUTUBE: "YouTube", X: "X", TIKTOK: "TikTok" };
export const socialPlatformLabel = (platform: string) => labels[platform] ?? platform;
const formatLabel = (post: SocialPost) => post.targets?.some(target => target.platform === "INSTAGRAM")
  ? post.targets.every(target => target.platform === "INSTAGRAM") ? "Reel" : "Video / Instagram Reel" : "Video";

function PostImage({ url }: { url?: string | null }) {
  const [failed, setFailed] = useState(false);
  const [privateUrl, setPrivateUrl] = useState<string | null>(null);
  const isPrivate = Boolean(url?.startsWith("nexaflow-social:"));
  useEffect(() => {
    if (!isPrivate || !url) return;
    const controller = new AbortController(); let objectUrl: string | undefined;
    loadSocialPostImage(url, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob); setPrivateUrl(objectUrl);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [isPrivate, url]);
  if (!url || failed) return <div className="flex aspect-[3/2] flex-col items-center justify-center gap-3 bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-muted)]"><span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--nx-border)] text-2xl">▧</span>{failed ? "Image preview unavailable" : "Text or video post"}</div>;
  if (isPrivate && !privateUrl) return <p role="status" className="flex aspect-[3/2] items-center justify-center bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-muted)]">Loading private image…</p>;
  // Provider/upload images have dynamic remote hosts; no credentials or referrer.
  return <img src={isPrivate ? privateUrl! : url} alt="Post attachment" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="aspect-[3/2] w-full object-contain bg-[var(--nx-surface-raised)]" />;
}

export function SocialPostViews({ posts, view, actions, badge }: {
  posts: SocialPost[]; view: "grid" | "table" | "list" | "agenda";
  actions: (post: SocialPost) => ReactNode; badge: (post: SocialPost) => ReactNode;
}) {
  if (view === "table") return <div className="max-w-full overflow-x-auto rounded-lg border border-[var(--nx-border)]">
    <table aria-label="Social posts" className="w-full min-w-[42rem] text-left text-sm">
      <thead className="bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"><tr>{["Post Content & Media", "Target Channels", "Timing & Delivery", "Status", "Actions"].map(label => <th key={label} scope="col" className="p-3">{label}</th>)}</tr></thead>
      <tbody className="divide-y divide-[var(--nx-border)]">{posts.map(post => <tr key={post.id}>
        <td className="max-w-xs p-3 align-top"><p className="break-words font-semibold text-[var(--nx-text)]">{post.title || post.captionPreview}</p>{post.title && <p className="mt-1 break-words text-[var(--nx-muted)]">{post.captionPreview}</p>}<p className="mt-1 text-xs text-[var(--nx-muted)]">{post.mediaCount} attachment{post.mediaCount === 1 ? "" : "s"}{post.format === "VIDEO" ? ` · ${formatLabel(post)}` : ""}</p></td>
        <td className="p-3 align-top text-[var(--nx-muted)]">{post.targets?.map(target => socialPlatformLabel(target.platform)).join(", ") || "No available targets"}</td>
        <td className="p-3 align-top text-[var(--nx-muted)]">{post.scheduledAt ? <time dateTime={post.scheduledAt}>{new Date(post.scheduledAt).toLocaleString()}</time> : "Unscheduled"}</td>
        <td className="p-3 align-top">{badge(post)}</td><td className="max-w-xs p-3 align-top"><div className="flex flex-wrap gap-2">{actions(post)}</div></td>
      </tr>)}</tbody>
    </table>
  </div>;
  return <ul aria-label={view === "grid" ? "Post grid" : "Post list"} className={view === "grid" ? "grid gap-4 sm:grid-cols-2 xl:grid-cols-3" : "divide-y divide-[var(--nx-border)] border-t border-[var(--nx-border)]"}>
    {posts.map(post => <li key={post.id} className={view === "grid" ? `${panel} flex min-w-0 flex-col overflow-hidden` : "flex min-w-0 flex-col gap-3 py-4 sm:flex-row sm:justify-between"}>
      <div className="min-w-0 flex-1">{view === "grid" && <div className="relative"><PostImage key={post.mediaPreviewUrl} url={post.mediaPreviewUrl} /><div className="absolute right-3 top-3 max-w-[calc(100%-1.5rem)]">{badge(post)}</div></div>}
        <div className={view === "grid" ? "space-y-2 p-4" : "space-y-2"}>
          <p className="break-words text-sm font-semibold text-[var(--nx-text)]">{post.title || post.captionPreview}</p>
          {post.title && <p className="break-words text-sm leading-6 text-[var(--nx-muted)]">{post.captionPreview}</p>}
          <div className="flex flex-wrap gap-1.5 text-xs text-[var(--nx-muted)]">{post.targets?.length ? [...new Set(post.targets.map(target => target.platform))].map(platform => <span key={platform} className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-2 py-1">{socialPlatformLabel(platform)}</span>) : <span>{post.targetCount ? "Account unavailable" : "No target accounts"}</span>}{post.format === "VIDEO" && <span className="py-1">{formatLabel(post)}</span>}</div>
          {post.scheduledAt && <time className="block text-xs text-[var(--nx-muted)]" dateTime={post.scheduledAt}>{new Date(post.scheduledAt).toLocaleString()}</time>}
          {!post.scheduledAt && post.status === "DRAFT" && <p className="text-xs text-[var(--nx-muted)]">Unscheduled draft</p>}
          {post.locationId && <p className="break-all text-xs text-[var(--nx-muted)]">Location ID {post.locationId}</p>}
          {post.publishingUncertain && <p className="nx-action-danger text-xs">Delivery unconfirmed. Check the original provider post before sending again.</p>}
        </div>
      </div>
      <div className={`flex flex-wrap items-start gap-2 ${view === "grid" ? "border-t border-[var(--nx-border)] p-3" : "sm:max-w-sm"}`}>{view !== "grid" && badge(post)}{actions(post)}</div>
    </li>)}
  </ul>;
}

export function SocialPlatformPreview({ caption, title, mediaUrl, imageFile, video, targets }: {
  caption: string; title?: string | null; mediaUrl?: string | null; video?: boolean;
  imageFile?: File;
  targets: Array<{ platform: string; handle?: string }>;
}) {
  const platforms = [...new Set(targets.map(target => target.platform))];
  const [selected, setSelected] = useState<string | null>(null);
  const [localImage, setLocalImage] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    if (!imageFile) return;
    const url = URL.createObjectURL(imageFile); setLocalImage({ file: imageFile, url });
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);
  const imageUrl = imageFile && localImage?.file === imageFile ? localImage.url : mediaUrl;
  const platform = selected && platforms.includes(selected) ? selected : platforms[0] ?? "FACEBOOK";
  return <section aria-label="Platform preview" className={`${panel} min-w-0 overflow-hidden`}>
    <div role="group" aria-label="Preview platform" className="flex flex-wrap gap-2 border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">{(platforms.length ? platforms : ["FACEBOOK"]).map(item => <button type="button" key={item} aria-pressed={platform === item} onClick={() => setSelected(item)} className={`nx-workspace-button min-h-11 px-3 text-xs ${platform === item ? "nx-workspace-button-primary" : ""}`}>{socialPlatformLabel(item)}</button>)}</div>
    <div className="flex min-w-0 items-center gap-3 p-4"><span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--nx-brand-soft)] font-semibold text-[var(--nx-brand)]">{socialPlatformLabel(platform).slice(0, 1)}</span><div className="min-w-0"><p className="break-all text-sm font-semibold text-[var(--nx-text)]">{targets.find(target => target.platform === platform)?.handle || `${socialPlatformLabel(platform)} preview`}</p><p className="mt-0.5 text-xs text-[var(--nx-muted)]">{platform === "INSTAGRAM" && video ? "Instagram Reel" : video ? "Video post" : "Feed post"}</p></div></div>
    {video ? <div className="flex aspect-[4/3] flex-col items-center justify-center gap-3 bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-muted)]"><span aria-hidden="true" className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--nx-border)] text-xl">▶</span>{platform === "INSTAGRAM" ? "Instagram Reel" : `${socialPlatformLabel(platform)} video`}</div> : imageUrl && <PostImage key={imageUrl} url={imageUrl} />}
    <div className="space-y-3 p-4">
      {title && <p className="break-words text-sm font-semibold text-[var(--nx-text)]">{title}</p>}
      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[var(--nx-text)]">{caption || "Your caption appears here."}</p>
      <p className="border-t border-[var(--nx-border)] pt-3 text-xs leading-5 text-[var(--nx-muted)]">{!platforms.length && "Select a target account to preview its post. "}Preview only. The platform determines the final appearance.</p>
    </div>
  </section>;
}

export function SocialPostPreviewDialog({ post, close, edit, clone, busy }: {
  post: SocialPostDetail; close: () => void; edit: () => void; clone: () => void; busy: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} onClose={close} onCancel={event => { event.preventDefault(); close(); }} aria-labelledby="social-preview-heading" className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] backdrop:bg-black/50">
    <div className="mb-4 flex items-center justify-between gap-3"><h2 id="social-preview-heading" className="font-semibold">Post preview</h2><button type="button" className="nx-workspace-button min-h-11 px-3" onClick={close}>Close preview</button></div>
    <SocialPlatformPreview caption={post.caption} title={post.title} mediaUrl={post.format !== "VIDEO" ? post.mediaUrls[0] : null} video={post.format === "VIDEO"} targets={post.targets ?? []} />
    {post.format === "VIDEO" && <p className="mt-3 text-sm text-[var(--nx-muted)]">{/^nexaflow-(youtube|social):/.test(post.mediaUrls[0] ?? "") ? "Private workspace video saved." : "Video attachment saved."}</p>}
    <p className="mt-3 text-sm text-[var(--nx-muted)]">{post.scheduledAt ? `Scheduled for ${new Date(post.scheduledAt).toLocaleString()}` : "Unscheduled"}</p>
    {post.publishingUncertain && <p role="note" className="nx-status-danger mt-3 rounded-lg border p-3 text-sm">The original delivery is unconfirmed. A clone is a separate unsent draft; verify the original before publishing again.</p>}
    {Boolean(post.commentTargets?.length) && <div className="mt-3 space-y-2 rounded-lg border border-[var(--nx-border)] p-3 text-sm"><p>Use this published post ID when choosing specific posts in Comment to DM.</p>{post.commentTargets!.map(target => <p key={target.platform + target.providerPostId} className="break-all">{socialPlatformLabel(target.platform)}: <code>{target.providerPostId}</code></p>)}<a className="nx-workspace-button min-h-11 px-3" href="/instagram">Set up Comment to DM</a></div>}
    <div className="mt-4 flex flex-wrap gap-2">{post.editable && <button type="button" className="nx-workspace-button min-h-11 px-3" disabled={busy} onClick={edit}>Edit post</button>}<button type="button" className="nx-workspace-button min-h-11 px-3" disabled={busy} onClick={clone}>Clone post</button></div>
  </dialog>;
}
