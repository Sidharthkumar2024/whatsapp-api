"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Permissions, RolePermissions, validateMediaUpload } from "@nexaflow/shared";
import { MarketingChannelsNav } from "../../src/components/MarketingChannelsNav";
import { DashboardShell } from "../../src/components/DashboardShell";
import { MetaPublishingConnect } from "../../src/components/MetaPublishingConnect";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, uploadSocialPostImage, uploadSocialPostVideo } from "../../src/lib/api";
import { channelEnabled } from "../../src/lib/channelAvailability";
import { SocialPublishingCalendar } from "./SocialPublishingCalendar";
import { SocialPostViews, SocialPlatformPreview, SocialPostPreviewDialog, type SocialPost, type SocialPostDetail } from "./SocialPostViews";
import { addCalendarDays, localDateKey, scheduledDateKey, scheduleForCalendarDay } from "./social-calendar";

interface Account {
  id: string;
  platform: string;
  handle: string;
  externalId: string | null;
  status: string;
  hasToken: boolean;
}

type Post = SocialPost;

interface PublishOutcome {
  status: "PUBLISHED" | "FAILED" | "PROCESSING";
  results: Array<{ ok: boolean; outcomeUncertain?: boolean }>;
}

const publishPlatforms = ["FACEBOOK", "INSTAGRAM"] as const;
type PublishPlatform = (typeof publishPlatforms)[number];
const oauthPlatforms = ["YOUTUBE", "LINKEDIN"] as const;
type OAuthPlatform = (typeof oauthPlatforms)[number];
const oauthProviders = {
  YOUTUBE: { path: "youtube", label: "YouTube", host: "https://accounts.google.com", authorization: "/o/oauth2/v2/auth" },
  LINKEDIN: { path: "linkedin", label: "LinkedIn", host: "https://www.linkedin.com", authorization: "/oauth/v2/authorization" },
} as const;
const unavailableOAuth = { YOUTUBE: false, LINKEDIN: false };
type PostFormat = "FEED" | "VIDEO";
type MediaDraft = { url: string; upload: { file: File; hostedUrl?: string; workspaceTarget?: "youtube" | "linkedin" } | null };
const emptyMedia: MediaDraft = { url: "", upload: null };
const maxVideoBytes = 16 * 1024 * 1024;
const youtubeVisibility = ["public", "unlisted", "private"] as const;
type YouTubeVisibility = (typeof youtubeVisibility)[number];
const youtubeCategories = [
  ["22", "People & Blogs"], ["1", "Film & Animation"], ["10", "Music"], ["17", "Sports"],
  ["20", "Gaming"], ["24", "Entertainment"], ["26", "Howto & Style"], ["27", "Education"], ["28", "Science & Technology"],
] as const;

const platformLabels: Record<string, string> = {
  FACEBOOK: "Facebook", INSTAGRAM: "Instagram", LINKEDIN: "LinkedIn",
  X: "X", YOUTUBE: "YouTube", TIKTOK: "TikTok",
};

const postStatuses = [
  { key: "ALL", label: "All posts" },
  { key: "DRAFT", label: "Draft" },
  { key: "SCHEDULED", label: "Scheduled" },
  { key: "PUBLISHING", label: "Publishing" },
  { key: "PROCESSING", label: "Processing" },
  { key: "PUBLISHED", label: "Published" },
  { key: "FAILED", label: "Failed" },
] as const;

const statusTones: Record<string, string> = {
  CONNECTED: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  PUBLISHED: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  SCHEDULED: "bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200",
  PUBLISHING: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  PROCESSING: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  FAILED: "bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-200",
};

const apiBase = "/api/v1/social";
const panel = "nx-surface rounded-xl border border-[var(--nx-border)]";
const field = "nx-workspace-field min-h-11 w-full min-w-0 rounded-lg border px-3 py-2 text-sm";
const button = "nx-workspace-button min-h-10 px-3 text-sm font-semibold";
const primaryButton = `${button} nx-workspace-button-primary`;

type Connection = {
  platform: PublishPlatform;
  handle: string;
  externalId: string;
  accessToken: string;
  savedAccount?: Account;
};

function labelFor(platform: string) {
  return platformLabels[platform] ?? platform;
}

function statusLabel(status: string) {
  return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();
}

function isPublishPlatform(platform: string): platform is PublishPlatform {
  return publishPlatforms.some(option => option === platform);
}

function isOAuthPlatform(platform: string): platform is OAuthPlatform {
  return oauthPlatforms.some(option => option === platform);
}

function publicMediaUrl(value: string, format: PostFormat) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (format === "VIDEO") return url.protocol === "https:" && /\.mp4$/i.test(url.pathname) ? url.href : null;
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function youtubeMediaReference(value: string, tenantId: string | null) {
  const match = /^nexaflow-youtube:\/\/([a-z\d_-]+)\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\.mp4$/i.exec(value);
  return match?.[1] === tenantId ? value : null;
}

function linkedInMediaReference(value: string, tenantId: string | null, format: PostFormat) {
  const match = /^nexaflow-social:\/\/([a-z\d_-]+)\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\.(jpg|mp4)$/i.exec(value);
  return match?.[1] === tenantId && match[3].toLowerCase() === (format === "VIDEO" ? "mp4" : "jpg") ? value : null;
}

function futureSchedule(value: string, now = Date.now()) {
  if (!value) return null;
  const date = new Date(value);
  return date.getTime() > now ? date : null;
}

function oauthAuthorizationUrl(value: string, platform: OAuthPlatform) {
  const provider = oauthProviders[platform];
  const url = new URL(value);
  if (url.origin !== provider.host || url.username || url.password || url.pathname !== provider.authorization) {
    throw new ApiClientError("UNKNOWN", 502, `Could not open a verified ${platform === "YOUTUBE" ? "Google" : "LinkedIn"} sign-in page.`);
  }
  return url.href;
}

function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${statusTones[status] ?? "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>{label ?? statusLabel(status)}</span>;
}

function VideoPreview({ file, url }: { file?: File; url: string | null }) {
  const [preview, setPreview] = useState<{ file: File; href: string } | null>(null);
  useEffect(() => {
    if (!file) return;
    const href = URL.createObjectURL(file);
    setPreview({ file, href });
    return () => URL.revokeObjectURL(href);
  }, [file]);
  const source = file ? preview?.file === file ? preview.href : null : url;
  if (!source) return null;
  return <video aria-label="Video preview" controls preload="none" src={source} className="mt-2 max-h-64 w-full max-w-sm rounded-lg bg-black" />;
}

export default function SocialPage() {
  const { user, access, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  if (loading || !user) return <div className="p-5 text-sm text-[var(--nx-muted)]">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <MarketingChannelsNav current="/social" role={user.role} permissions={access?.permissions} features={features} products={products} />
      {products?.social_scheduling !== false && RolePermissions[user.role].includes(Permissions.SOCIAL_MANAGE) && (!access || access.permissions.includes(Permissions.SOCIAL_MANAGE))
        ? <SocialWorkspace key={`${user.tenantId}:${user.id}`} features={features} tenantId={user.tenantId} />
        : <p role="status" className="text-sm text-[var(--nx-muted)]">Your role does not have permission to manage Social Publishing.</p>}
    </DashboardShell>
  );
}

function SocialWorkspace({ features, tenantId }: { features: Record<string, boolean> | null; tenantId: string | null }) {
  const [session] = useState(captureBrowserSession);
  const [data, setData] = useState<{ accounts: Account[]; posts: Post[]; oauthEnabled: Record<OAuthPlatform, boolean | null> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const activeRequest = useRef(false);
  const publishingDeepLinkHandled = useRef(false);

  const [connection, setConnection] = useState<Connection | null>(null);
  const advancedConnection = useRef<HTMLDetailsElement>(null);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [format, setFormat] = useState<PostFormat>("FEED");
  const [locationId, setLocationId] = useState("");
  const [mediaDrafts, setMediaDrafts] = useState<Record<PostFormat, MediaDraft>>({ FEED: emptyMedia, VIDEO: emptyMedia });
  const [youtubePrivacy, setYoutubePrivacy] = useState<YouTubeVisibility | "">("");
  const [youtubeAudience, setYoutubeAudience] = useState<"yes" | "no" | "">("");
  const [youtubeCategory, setYoutubeCategory] = useState("22");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [scheduledAt, setScheduledAt] = useState("");
  const [delivery, setDelivery] = useState<"DRAFT" | "SCHEDULE" | "NOW">("DRAFT");
  const [channel, setChannel] = useState("ALL");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<(typeof postStatuses)[number]["key"]>("ALL");
  const [view, setView] = useState<"list" | "grid" | "table" | "agenda" | "calendar">("grid");
  const [editing, setEditing] = useState<SocialPostDetail | null>(null);
  const [preview, setPreview] = useState<SocialPostDetail | null>(null);
  const [dirty, setDirty] = useState(false);
  const [mediaChanged, setMediaChanged] = useState(false);
  const composer = useRef<HTMLElement>(null);
  const [calendarStart, setCalendarStart] = useState(() => localDateKey(new Date()));
  const scheduleInput = useRef<HTMLInputElement>(null);
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const videoPost = format === "VIDEO";
  const { url: mediaInput, upload } = mediaDrafts[format];
  const mediaLabel = videoPost ? "video" : "image";
  const savedMediaAvailable = Boolean(editing && !mediaChanged && format === editing.format && editing.mediaUrls.length);

  function changeMedia(next: MediaDraft) {
    setDirty(true); setMediaChanged(true);
    setMediaDrafts((drafts) => ({ ...drafts, [format]: next }));
  }

  const availablePlatforms = publishPlatforms.filter(platform => channelEnabled(features, platform));
  const accounts = data?.accounts ?? [];
  const posts = data?.posts ?? [];
  const oauthEnabled = data?.oauthEnabled ?? unavailableOAuth;
  const connectedPlatforms = oauthPlatforms.filter(platform => oauthEnabled[platform]);
  const publishAccounts = accounts.filter(account => (isOAuthPlatform(account.platform) ? oauthEnabled[account.platform]
    : isPublishPlatform(account.platform) && availablePlatforms.includes(account.platform)) &&
    account.status === "CONNECTED" && account.hasToken && account.externalId);
  const publishAccountIds = new Set(publishAccounts.map(account => account.id));
  const selectedAccounts = publishAccounts.filter(account => selectedIds.includes(account.id));
  const selectsInstagram = selectedAccounts.some(account => account.platform === "INSTAGRAM");
  const selectsYouTube = selectedAccounts.some(account => account.platform === "YOUTUBE");
  const selectsLinkedIn = selectedAccounts.some(account => account.platform === "LINKEDIN");
  const privateTarget = selectsYouTube ? "youtube" : selectsLinkedIn ? "linkedin" : undefined;
  const mediaUrl = !selectsYouTube && !selectsLinkedIn && mediaInput.trim() ? publicMediaUrl(mediaInput.trim(), format) : null;
  const imagePreviewUrl = !videoPost && savedMediaAvailable ? editing?.mediaUrls[0] ?? null : mediaUrl;
  const captionSize = selectsYouTube ? new TextEncoder().encode(caption.trim()).length : selectsLinkedIn ? [...caption.trim()].length : caption.trim().length;
  const captionLimit = selectsYouTube ? 5000 : selectsLinkedIn ? 3000 : selectsInstagram ? 2200 : 63206;
  const captionUsage = selectsYouTube ? "UTF-8 bytes · YouTube description" : `characters · ${selectsLinkedIn ? "LinkedIn" : selectsInstagram ? "Instagram" : selectedAccounts.length ? "Facebook" : "Facebook draft"}`;
  const channelOptions = [...new Set([...publishPlatforms, ...connectedPlatforms, ...posts.flatMap(post => post.targets?.map(target => target.platform) ?? [])])];
  const calendarEnd = addCalendarDays(calendarStart, 29);
  const matchingPosts = posts.filter(post => {
    if (channel !== "ALL" && !post.targets?.some(target => target.platform === channel)) return false;
    if (![post.title, post.captionPreview].some(text => text?.toLowerCase().includes(query.trim().toLowerCase()))) return false;
    if (view === "list" || view === "grid" || view === "table") return true;
    if (!post.scheduledAt) return false;
    if (view === "agenda") return true;
    const day = scheduledDateKey(post.scheduledAt);
    return Boolean(day && day >= calendarStart && day <= calendarEnd);
  });
  const counts = new Map<string, number>();
  for (const post of matchingPosts) counts.set(post.status, (counts.get(post.status) ?? 0) + 1);
  const visiblePosts = matchingPosts.filter(post => status === "ALL" || post.status === status);
  if (view === "agenda") {
    visiblePosts.sort((first, second) => (first.scheduledAt ?? "").localeCompare(second.scheduledAt ?? ""));
  }

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const [accounts, posts, youtube, linkedin] = await Promise.all([
      api.get<Account[]>(`${apiBase}/accounts`, { signal }),
      api.get<Post[]>(`${apiBase}/posts`, { signal }),
      api.get<{ enabled: boolean }>(`${apiBase}/youtube/oauth/enabled`, { signal }).catch(() => null),
      api.get<{ enabled: boolean }>(`${apiBase}/linkedin/oauth/enabled`, { signal }).catch(() => null),
    ]);
    if (!signal?.aborted && browserSessionIsCurrent(session)) setData({ accounts, posts, oauthEnabled: { YOUTUBE: typeof youtube?.enabled === "boolean" ? youtube.enabled : null, LINKEDIN: typeof linkedin?.enabled === "boolean" ? linkedin.enabled : null } });
  }, [session]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch(e => {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) {
        setError(e instanceof ApiClientError ? e.message : "Could not load Social Publishing.");
      }
    });
    return () => controller.abort();
  }, [refresh, session]);

  useEffect(() => {
    if (!data || publishingDeepLinkHandled.current) return;
    publishingDeepLinkHandled.current = true;
    // These sections render after the data loads, too late for the browser's own jump.
    if (["#social-accounts-heading", "#social-posts-heading"].includes(window.location.hash)) {
      requestAnimationFrame(() => document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ behavior: "instant", block: "start" }));
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get("platform") !== "YOUTUBE" || dirty || editing || caption || title || selectedIds.length) return;
    const requested = params.get("account");
    const account = data.oauthEnabled.YOUTUBE ? data.accounts.find(item => item.platform === "YOUTUBE" && item.status === "CONNECTED" && item.hasToken && /^UC[A-Za-z0-9_-]{22}$/.test(item.externalId ?? "") && (!requested || item.id === requested)) : null;
    if (!account) { setNotice("Connect or select an available YouTube channel before preparing a video. No account was selected from this link."); return; }
    setChannel("YOUTUBE"); setSelectedIds([account.id]); setFormat("VIDEO");
    requestAnimationFrame(() => { composer.current?.scrollIntoView({ behavior: "instant", block: "start" }); composer.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true }); });
  }, [data, dirty, editing, caption, title, selectedIds]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const provider = Object.values(oauthProviders).find(({ path }) => /^(connected|error)$/.test(url.searchParams.get(path) ?? ""));
    if (!provider) return;
    if (url.searchParams.get(provider.path) === "connected") setNotice(`${provider.label} ${provider.path === "youtube" ? "channel" : "profile"} connected.`);
    else setError(`Could not connect ${provider.label}. Try again from Accounts.`);
    url.searchParams.delete(provider.path);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  async function perform(action: string, operation?: () => Promise<void>) {
    if (activeRequest.current || !browserSessionIsCurrent(session)) return;
    activeRequest.current = true;
    setBusy(action);
    setError(null);
    setNotice(null);
    try {
      await operation?.();
      if (browserSessionIsCurrent(session)) await refresh();
    } catch (e) {
      if (browserSessionIsCurrent(session)) {
        setError(e instanceof ApiClientError ? e.message : "Could not complete the request. Try again.");
      }
    } finally {
      activeRequest.current = false;
      setBusy(null);
    }
  }

  async function publishPost(post: Post) {
    await perform(post.id, async () => {
      const outcome = await api.post<PublishOutcome>(`${apiBase}/posts/${encodeURIComponent(post.id)}/publish`, {});
      if (outcome.status === "PUBLISHED") {
        setNotice(post.targets?.some(target => target.platform === "YOUTUBE")
          ? "Uploaded to YouTube. Check YouTube Studio for processing and visibility."
          : post.targets?.some(target => target.platform === "LINKEDIN") && post.mediaCount && post.format !== "VIDEO"
            ? "LinkedIn accepted the post. Check LinkedIn for photo processing and final visibility." : "Post published.");
      } else if (outcome.status === "PROCESSING") {
        setNotice(`${post.targets?.some(target => target.platform === "LINKEDIN") ? "LinkedIn" : "Meta"} is processing the video. We’ll check its status automatically.`);
      } else if (outcome.results.some(result => result.outcomeUncertain)) {
        setError("Publishing could not be confirmed for every account. Check the selected provider accounts before trying again.");
      } else {
        const published = outcome.results.filter(result => result.ok).length;
        setError(published > 0
          ? `Published to ${published} of ${post.targetCount} accounts. Check the remaining accounts before retrying.`
          : "No account accepted this post. Check your publishing accounts and try again.");
      }
    });
  }

  function openConnection(account?: Account) {
    const platform = account?.platform ?? availablePlatforms[0];
    if (!platform || !isPublishPlatform(platform) || !availablePlatforms.includes(platform)) return;
    if (advancedConnection.current) advancedConnection.current.open = true;
    setError(null);
    setConnection({
      platform, handle: account?.handle ?? "", externalId: account?.externalId ?? "", accessToken: "", savedAccount: account,
    });
  }

  function connectOAuth(platform: OAuthPlatform) {
    if (!oauthEnabled[platform]) return;
    void perform(platform, async () => {
      const result = await api.post<{ authorizationUrl: string }>(`${apiBase}/${oauthProviders[platform].path}/oauth/start`, {}, { credentials: "include" });
      if (browserSessionIsCurrent(session)) window.location.assign(oauthAuthorizationUrl(result.authorizationUrl, platform));
    });
  }

  function togglePublishAccount(account: Account) {
    setDirty(true);
    if (selectedIds.includes(account.id)) {
      setSelectedIds(selectedIds.filter(id => id !== account.id));
    } else if (isOAuthPlatform(account.platform)) {
      setMediaChanged(true);
      setFormat(account.platform === "YOUTUBE" ? "VIDEO" : "FEED");
      setSelectedIds([account.id]);
    } else {
      setSelectedIds(selectsYouTube || selectsLinkedIn ? [account.id] : [...selectedIds, account.id]);
    }
    setError(null);
  }

  async function saveConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!connection || !availablePlatforms.includes(connection.platform)) return;
    if (!connection.handle.trim() || !connection.externalId.trim()) {
      return setError("Enter the account handle and provider account ID.");
    }
    if (!connection.accessToken.trim() && !connection.savedAccount?.hasToken) return setError("Enter an access token.");
    await perform("connect", async () => {
      await api.post(`${apiBase}/accounts`, {
        platform: connection.platform,
        handle: connection.handle.trim(),
        externalId: connection.externalId.trim(),
        accessToken: connection.accessToken.trim() || undefined,
      });
      if (browserSessionIsCurrent(session)) {
        setConnection(null);
        setNotice("Connection saved.");
      }
    });
  }

  async function savePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedIds.some(id => !publishAccountIds.has(id))) return setError("A selected publishing account is unavailable. Refresh or choose another account.");
    if (!caption.trim()) return setError(selectsYouTube ? "Write a video description." : "Write a caption.");
    const postTitle = title.trim();
    if (selectsYouTube && (!videoPost || !postTitle || Array.from(postTitle).length > 100)) return setError("Choose Video and enter a YouTube title of up to 100 characters.");
    if (selectsYouTube && captionSize > captionLimit) return setError("Shorten the YouTube description to 5,000 UTF-8 bytes.");
    if (selectsYouTube && /[<>]/.test(postTitle + caption)) return setError("Remove angle brackets from the YouTube title and description.");
    if (selectsYouTube && (!youtubePrivacy || !youtubeAudience)) return setError("Choose YouTube visibility and whether the video is made for kids.");
    if (selectsLinkedIn && captionSize > captionLimit) return setError("Shorten the LinkedIn post to 3,000 characters.");
    const placeId = videoPost || selectsLinkedIn ? "" : locationId.trim();
    if (placeId && !/^[1-9][0-9]{0,29}$/.test(placeId)) return setError("Enter a numeric Meta Place Page ID for the location.");
    if (!selectsYouTube && !selectsLinkedIn && mediaInput.trim() && !mediaUrl) return setError(videoPost ? "Enter a public HTTPS URL ending in .mp4." : "Enter a public HTTP or HTTPS image URL.");
    const schedule = futureSchedule(scheduledAt);
    if (delivery === "SCHEDULE" && !schedule) return setError("Choose a future time for the scheduled post.");
    if (delivery === "NOW" && !selectedAccounts.length) return setError("Select a publishing account to publish this post.");
    if (scheduledAt && !schedule) return setError("Choose a future time for the scheduled post.");
    if ((schedule || delivery === "NOW") && selectedAccounts.length === 0) return setError("Select a publishing account to schedule this post.");
    if ((schedule || delivery === "NOW") && (videoPost || selectsInstagram) && !mediaUrl && !upload && !savedMediaAvailable) {
      return setError(selectsYouTube ? "Upload an MP4 to schedule a YouTube video." : videoPost ? "Add an MP4 video to schedule a video post." : "Add an image to schedule an Instagram post.");
    }
    if ((schedule || delivery === "NOW") && selectsInstagram && caption.trim().length > 2200) return setError("Shorten the Instagram caption to 2,200 characters before scheduling.");
    await perform("save", async () => {
      let attachment = mediaUrl ?? (upload?.workspaceTarget === privateTarget ? upload?.hostedUrl : undefined);
      if (upload && !attachment) {
        setBusy("upload");
        const uploaded = videoPost ? await uploadSocialPostVideo(upload.file, selectsLinkedIn ? "linkedin" : selectsYouTube) : await uploadSocialPostImage(upload.file, selectsLinkedIn ? "linkedin" : undefined);
        if (!browserSessionIsCurrent(session)) return;
        attachment = (selectsYouTube ? youtubeMediaReference(uploaded.url, tenantId) : selectsLinkedIn ? linkedInMediaReference(uploaded.url, tenantId, format) : publicMediaUrl(uploaded.url, format)) ?? undefined;
        if (!attachment) throw new ApiClientError("UNKNOWN", 502, privateTarget
          ? "Media storage did not confirm a private workspace upload." : `Media storage did not return a public ${mediaLabel} URL.`);
        changeMedia({ url: "", upload: { ...upload, hostedUrl: attachment, workspaceTarget: privateTarget } });
        setBusy("save");
      }
      const body = {
        ...(postTitle && { title: postTitle }),
        caption: caption.trim(),
        ...(videoPost && { format }),
        ...(selectsYouTube && { youtubeOptions: { categoryId: youtubeCategory, privacyStatus: youtubePrivacy, madeForKids: youtubeAudience === "yes" } }),
        ...(placeId && { locationId: placeId }),
        targetAccountIds: selectedAccounts.map(account => account.id),
        ...(attachment && { mediaUrls: [attachment] }),
        scheduledAt: schedule?.toISOString() ?? null,
      };
      const saved = editing ? await api.patch<Post>(`${apiBase}/posts/${encodeURIComponent(editing.id)}`, { ...body, title: postTitle || null, format, youtubeOptions: selectsYouTube ? body.youtubeOptions : null, locationId: placeId || null,
        mediaUrls: savedMediaAvailable ? editing.mediaUrls : attachment ? [attachment] : [], expectedUpdatedAt: editing.updatedAt }) : await api.post<Post>(`${apiBase}/posts`, body);
      if (browserSessionIsCurrent(session)) {
        setEditing(null); setDirty(false); setMediaChanged(false); setDelivery("DRAFT");
        setTitle("");
        setCaption("");
        setYoutubePrivacy("");
        setYoutubeAudience("");
        setYoutubeCategory("22");
        setLocationId("");
        setMediaDrafts({ FEED: emptyMedia, VIDEO: emptyMedia });
        setSelectedIds([]);
        setScheduledAt("");
        setNotice(editing ? schedule ? "Schedule updated." : "Draft updated." : schedule ? "Post scheduled." : "Draft saved.");
      }
      if (delivery === "NOW" && browserSessionIsCurrent(session)) {
        const outcome = await api.post<PublishOutcome>(`${apiBase}/posts/${encodeURIComponent(saved.id)}/publish`, {}).catch(async error => { await refresh(); throw error; });
        if (outcome.status === "PUBLISHED") setNotice(selectsYouTube ? "Uploaded to YouTube. Check YouTube Studio for processing and visibility." : selectsLinkedIn && attachment && !videoPost ? "LinkedIn accepted the post. Check LinkedIn for photo processing and final visibility." : "Post published.");
        else if (outcome.status === "PROCESSING") setNotice(`${selectsLinkedIn ? "LinkedIn" : "Meta"} is processing the video. We’ll check its status automatically.`);
        else setError(outcome.results.some(result => result.outcomeUncertain) ? "Publishing could not be confirmed. The saved post is retained; check the provider before sending again." : "The post was saved, but publishing failed. Review the saved post and account status.");
      }
    });
  }

  function clearEditor() {
    setEditing(null); setTitle(""); setCaption(""); setFormat("FEED"); setLocationId("");
    setSelectedIds([]); setScheduledAt(""); setDelivery("DRAFT"); setMediaDrafts({ FEED: emptyMedia, VIDEO: emptyMedia });
    setYoutubePrivacy(""); setYoutubeAudience(""); setYoutubeCategory("22"); setDirty(false); setMediaChanged(false);
  }

  function focusComposer() {
    requestAnimationFrame(() => {
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      composer.current?.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth", block: "start" });
      composer.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
    });
  }

  function createNewPost() {
    if (busy || (dirty && !window.confirm("Discard unsaved post changes and start a new post?"))) return;
    clearEditor(); setError(null); setNotice(null); focusComposer();
  }

  function loadEditor(post: SocialPostDetail) {
    setEditing(post); setTitle(post.title ?? ""); setCaption(post.caption); setFormat(post.format ?? "FEED");
    setLocationId(post.locationId ?? ""); setSelectedIds(post.targetAccountIds);
    const date = post.scheduledAt ? new Date(post.scheduledAt) : null;
    setScheduledAt(date ? `${localDateKey(date)}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}` : "");
    setDelivery(date ? "SCHEDULE" : "DRAFT");
    setMediaDrafts({ FEED: emptyMedia, VIDEO: emptyMedia, [post.format ?? "FEED"]: { url: post.mediaUrls[0] ?? "", upload: null } });
    setYoutubePrivacy(post.youtubeOptions?.privacyStatus ?? "");
    setYoutubeAudience(post.youtubeOptions ? post.youtubeOptions.madeForKids ? "yes" : "no" : "");
    setYoutubeCategory(post.youtubeOptions?.categoryId ?? "22"); setDirty(false); setMediaChanged(false);
    focusComposer();
  }

  async function openPost(post: Post, action: "preview" | "edit") {
    if (action === "edit" && dirty && !window.confirm("Discard unsaved post changes and open this post?")) return;
    await perform(`open-${post.id}`, async () => {
      const detail = await api.get<SocialPostDetail>(`${apiBase}/posts/${encodeURIComponent(post.id)}`);
      if (!browserSessionIsCurrent(session)) return;
      if (action === "preview") setPreview(detail);
      else if (detail.editable) loadEditor(detail);
      else setError("This post was claimed or published. Preview it or clone it into a new draft.");
    });
  }

  async function duplicatePost(post: Post) {
    if (dirty && !window.confirm("Discard unsaved post changes and open a cloned draft?")) return;
    await perform(`clone-${post.id}`, async () => {
      const detail = await api.post<SocialPostDetail>(`${apiBase}/posts/${encodeURIComponent(post.id)}/clone`, {});
      if (!browserSessionIsCurrent(session)) return;
      loadEditor(detail); setView("grid"); setStatus("DRAFT");
      setNotice("Post cloned into an unscheduled draft. Review its accounts and content before publishing.");
    });
  }

  function postActions(post: Post) {
    const publishing = post.status === "PUBLISHING" || post.status === "PROCESSING";
    const canPublish = !publishing && post.status !== "PUBLISHED" && !post.publishingUncertain && Boolean(post.targetCount && post.targets?.length === post.targetCount && post.targets.every(target => publishAccountIds.has(target.id) && (!(post.format === "VIDEO" || target.platform === "INSTAGRAM") || post.mediaCount > 0)));
    const canEdit = post.editable ?? (post.status === "DRAFT" || post.status === "SCHEDULED");
    return <>
      <button type="button" className={button} disabled={Boolean(busy)} onClick={() => void openPost(post, "preview")}>{busy === `open-${post.id}` ? "Opening…" : "Preview"}</button>
      {canEdit && <button type="button" className={button} disabled={Boolean(busy)} onClick={() => void openPost(post, "edit")}>Edit</button>}
      <button type="button" className={button} disabled={Boolean(busy)} onClick={() => void duplicatePost(post)}>{busy === `clone-${post.id}` ? "Cloning…" : "Clone post"}</button>
      {canPublish && <button type="button" className={button} disabled={Boolean(busy)} onClick={() => void publishPost(post)}>Publish now</button>}
      <button type="button" className={button} disabled={Boolean(busy) || publishing} onClick={() => {
        if (window.confirm("Delete this post?")) void perform(post.id, async () => {
          await api.delete(`${apiBase}/posts/${encodeURIComponent(post.id)}`);
          if (editing?.id === post.id) clearEditor();
        });
      }}>Delete</button>
    </>;
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Social Publishing</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Draft, schedule and publish to {[...publishPlatforms, ...connectedPlatforms].map(labelFor).join(", ")}.</p>
        </div>
        <div className="flex flex-wrap gap-2"><Link href="/social/comment-replies" className={button}>Comment replies</Link><button type="button" className={button} disabled={Boolean(busy) || (!data && !error)} onClick={() => void perform("refresh")}>
          {busy === "refresh" ? "Refreshing…" : "Refresh"}
        </button></div>
      </header>
      {error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm font-medium">{error}</p>}
      {notice && <p role="status" className={`${panel} p-3 text-sm text-[var(--nx-text)]`}>{notice}</p>}
      {!data && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading accounts and posts…</p>}
      {data && <>
        <section aria-labelledby="social-posts-heading" className={`${panel} space-y-4 p-4 sm:p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 id="social-posts-heading" className="text-lg font-semibold text-[var(--nx-text)]">Posts</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Manage saved posts and their recorded delivery status.</p></div>
            <button type="button" className={primaryButton} disabled={Boolean(busy)} onClick={createNewPost}>Create New Post</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
            <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Search title or caption
              <input type="search" className={field} value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Channel
              <select className={`${field} nx-workspace-select`} value={channel} onChange={e => setChannel(e.target.value)}>
                <option value="ALL">All channels</option>
                {channelOptions.map(platform => <option key={platform} value={platform}>{labelFor(platform)}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div role="group" aria-label="Post view" className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={view === "calendar"} className={view === "calendar" ? primaryButton : button} onClick={() => setView("calendar")}>Calendar</button>
              <button type="button" aria-pressed={view === "grid"} className={view === "grid" ? primaryButton : button} onClick={() => setView("grid")}>Grid</button>
              <button type="button" aria-pressed={view === "table"} className={view === "table" ? primaryButton : button} onClick={() => setView("table")}>Table</button>
              <button type="button" aria-pressed={view === "list"} className={view === "list" ? primaryButton : button} onClick={() => setView("list")}>List</button>
              <button type="button" aria-pressed={view === "agenda"} className={view === "agenda" ? primaryButton : button} onClick={() => setView("agenda")}>Schedule</button>
            </div>
          </div>
          <div role="group" aria-label="Post status" className="flex flex-wrap gap-2">
            {postStatuses.map(option => (
              <button type="button" key={option.key} aria-pressed={status === option.key} className={`${status === option.key ? primaryButton : button} inline-flex min-w-0 items-center justify-center gap-2`}
                onClick={() => setStatus(option.key)}>
                {option.key === "PUBLISHED" && oauthEnabled.YOUTUBE ? "Published or uploaded" : option.label} <span className="rounded-md bg-black/10 px-1.5 py-0.5 text-xs tabular-nums">{option.key === "ALL" ? matchingPosts.length : counts.get(option.key) ?? 0}</span>
              </button>
            ))}
          </div>
          {view === "calendar" ? <SocialPublishingCalendar posts={visiblePosts} start={calendarStart} onStartChange={setCalendarStart} onPreview={id => { const post = posts.find(item => item.id === id); if (post) void openPost(post, "preview"); }}
            selectedDay={scheduledAt ? scheduledAt.split("T")[0] : null} disabled={Boolean(busy)} onCompose={day => {
              setScheduledAt(scheduleForCalendarDay(day, scheduledAt)); setDelivery("SCHEDULE"); setDirty(true);
              if (day < localDateKey(new Date())) setNotice("This calendar date is in the past. Choose a future date and time before scheduling.");
              scheduleInput.current?.scrollIntoView({ behavior: "smooth", block: "center" });
              scheduleInput.current?.focus({ preventScroll: true });
            }} /> : visiblePosts.length ? (
            <SocialPostViews posts={visiblePosts} view={view} actions={postActions} badge={post => <StatusBadge status={post.status} label={post.status === "PUBLISHED" && post.targets?.some(target => target.platform === "YOUTUBE") ? "Uploaded" : undefined} />} />
          ) : <p className="text-sm text-[var(--nx-muted)]">{posts.length ? "No posts match this view." : "No posts yet."}</p>}
        </section>
        <section id="social-composer" ref={composer} aria-labelledby="social-composer-heading" className={`${panel} scroll-mt-6 p-4 sm:p-5`}>
          <h2 id="social-composer-heading" className="text-lg font-semibold text-[var(--nx-text)]">Compose a post</h2>
          {editing && <div className="mt-2 flex flex-wrap items-center gap-3"><p role="status" className="text-sm text-[var(--nx-text)]">Editing {editing.title || editing.captionPreview}</p><button type="button" className={button} disabled={Boolean(busy)} onClick={() => { if (!dirty || window.confirm("Discard unsaved post changes?")) clearEditor(); }}>Cancel editing</button></div>}
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Choose your accounts, prepare the post and review each platform before saving or publishing.</p>
          <div className="mt-5 grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(19rem,2fr)]">
          <form aria-label="Social post editor" onSubmit={savePost} onChange={() => setDirty(true)} className="min-w-0 space-y-5">
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-[var(--nx-text)]">Publish to</legend>
              <p className="text-xs text-[var(--nx-muted)]">Select target accounts · {selectedAccounts.length} selected</p>
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                {publishAccounts.map(account => (
                  <button type="button" key={account.id} className={`${selectedIds.includes(account.id) ? primaryButton : button} flex min-h-16 min-w-0 items-center gap-3 px-3 py-3 text-left`}
                    aria-label={`${labelFor(account.platform)} · ${account.handle}`} aria-pressed={selectedIds.includes(account.id)} disabled={Boolean(busy) || (selectedAccounts.length >= 20 && !isOAuthPlatform(account.platform) && !selectedIds.includes(account.id))}
                    onClick={() => togglePublishAccount(account)}>
                    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-current/20 text-base font-bold">{labelFor(account.platform).slice(0, 1)}</span>
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{labelFor(account.platform)}</span><span className="block break-all text-xs font-normal">{account.handle}</span></span>
                    <span aria-hidden="true" className="shrink-0 text-base">{selectedIds.includes(account.id) ? "✓" : "+"}</span>
                  </button>
                ))}
                {selectedIds.filter(id => !publishAccountIds.has(id)).map(id => <span key={id} className="nx-status-danger flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">Unavailable saved account<button type="button" className={button} disabled={Boolean(busy)} onClick={() => { setSelectedIds(ids => ids.filter(item => item !== id)); setDirty(true); }}>Remove unavailable account</button></span>)}
                {publishAccounts.length === 0 && <p className="text-sm text-[var(--nx-muted)]">Connect an account to publish.</p>}
              </div>
              {connectedPlatforms.length > 0 && <p className="text-xs text-[var(--nx-muted)]">Publish separately to each {connectedPlatforms.map(labelFor).join(" or ")} account.</p>}
            </fieldset>
            {(!selectsLinkedIn || videoPost || upload || savedMediaAvailable) && <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">{selectsYouTube ? "Video title" : selectsLinkedIn ? "Media title (optional)" : "Post title (optional)"}
              <input className={field} maxLength={selectsYouTube ? 200 : 120} required={selectsYouTube} value={title} disabled={Boolean(busy)} onChange={event => setTitle(event.target.value)} />
            </label>}
            <div className={`grid items-start gap-3 ${videoPost || selectsLinkedIn ? "" : "sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"}`}>
              <div className="space-y-1">
                <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">{selectsYouTube ? "Description" : "Caption"}
                  <textarea className={field} required rows={5} maxLength={63206} value={caption} disabled={Boolean(busy)} aria-describedby="social-caption-help" onChange={e => setCaption(e.target.value)} />
                </label>
                <p id="social-caption-help" className={`text-xs leading-5 ${captionSize > captionLimit ? "nx-action-danger font-semibold" : "text-[var(--nx-muted)]"}`}>
                  {captionSize.toLocaleString()} / {captionLimit.toLocaleString()} {captionUsage} limit.
                  {selectsInstagram && caption.trim().length > 2200 && " Your draft text is kept; shorten it before scheduling or publishing."}
                  {!selectedAccounts.length && " Select an account to check its platform limit."}
                </p>
              </div>
              {!videoPost && !selectsLinkedIn && <div className="space-y-1">
                <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Location (optional)
                  <input className={field} inputMode="numeric" maxLength={30} value={locationId} disabled={Boolean(busy)}
                    aria-describedby="social-location-help" onChange={event => setLocationId(event.target.value)} />
                </label>
                <p id="social-location-help" className="text-xs leading-5 text-[var(--nx-muted)]">Enter the numeric Meta Place Page ID to tag a location on Facebook or Instagram.</p>
              </div>}
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-[var(--nx-text)]">Post format</legend>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={`${videoPost ? button : primaryButton} min-h-14 whitespace-normal py-3`} disabled={Boolean(busy) || selectsYouTube} aria-pressed={!videoPost} onClick={() => { setFormat("FEED"); setDirty(true); setMediaChanged(true); setError(null); }}>{selectsLinkedIn ? "Text or photo" : selectsInstagram && !selectedAccounts.some(account => account.platform === "FACEBOOK") ? "Image post" : "Feed post"}</button>
                <button type="button" className={`${videoPost ? primaryButton : button} min-h-14 whitespace-normal py-3`} disabled={Boolean(busy)} aria-pressed={videoPost} onClick={() => { setFormat("VIDEO"); setDirty(true); setMediaChanged(true); setError(null); }}>{selectsInstagram ? selectedAccounts.some(account => account.platform === "FACEBOOK") ? "Video / Instagram Reel" : "Reel" : "Video"}</button>
              </div>
              <p className="text-xs text-[var(--nx-muted)]">{selectsYouTube ? "YouTube publishes your upload as a video. YouTube determines Shorts eligibility from the uploaded video." : selectsLinkedIn ? "LinkedIn publishes text, one photo or one video to your authorized personal profile. Reels are not a LinkedIn format." : videoPost
                ? "Published as a video on Facebook and a Reel on Instagram. Location tags are available on feed posts."
                : "Write a Facebook feed post or add an image for Facebook and Instagram."}</p>
            </fieldset>
            {selectsYouTube && <fieldset className="grid gap-3 sm:grid-cols-3">
              <legend className="mb-2 text-sm font-medium text-[var(--nx-text)]">YouTube settings</legend>
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Visibility
                <select className={`${field} nx-workspace-select`} required disabled={Boolean(busy)} value={youtubePrivacy} onChange={event => setYoutubePrivacy(event.target.value as YouTubeVisibility | "")}>
                  <option value="">Select visibility</option>
                  {youtubeVisibility.map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Made for kids?
                <select className={`${field} nx-workspace-select`} required disabled={Boolean(busy)} value={youtubeAudience} onChange={event => setYoutubeAudience(event.target.value as "yes" | "no" | "")}>
                  <option value="">Select audience</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Category
                <select className={`${field} nx-workspace-select`} disabled={Boolean(busy)} value={youtubeCategory} onChange={event => setYoutubeCategory(event.target.value)}>
                  {youtubeCategories.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
            </fieldset>}
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-[var(--nx-text)]">{videoPost ? "Post video" : "Post image"}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Upload {mediaLabel}
                  <input type="file" accept={videoPost ? "video/mp4,.mp4" : "image/jpeg,image/png"} className={field} disabled={Boolean(busy)}
                    aria-describedby="social-media-help" onChange={event => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (!file) return;
                      const valid = videoPost
                        ? file.type === "video/mp4" && file.size >= (selectsLinkedIn ? 75_000 : 1) && file.size <= maxVideoBytes
                        : validateMediaUpload("image", file.type, file.size).length === 0;
                      if (!valid) {
                        setError(videoPost ? selectsLinkedIn ? "Choose an MP4 from 75 KB to 16 MB for LinkedIn." : "Choose an MP4 video up to 16 MB." : "Choose a JPEG or PNG image up to 5 MB.");
                        return;
                      }
                      setError(null);
                      changeMedia({ url: "", upload: { file } });
                    }} />
                </label>
                {!privateTarget && <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">{videoPost ? "Video URL" : "Image URL"}
                  <input type="url" className={field} required={Boolean(!videoPost && scheduledAt && selectsInstagram && !upload)}
                    value={mediaInput} disabled={Boolean(busy)} aria-describedby="social-media-help"
                    onChange={event => {
                      const value = event.target.value;
                      changeMedia({ url: value, upload: value.trim() ? null : upload });
                    }} />
                </label>}
              </div>
              <p id="social-media-help" className="text-sm text-[var(--nx-muted)]">
                {selectsYouTube ? "Upload an MP4 up to 16 MB. A video is required to schedule or publish."
                  : selectsLinkedIn ? videoPost ? "Upload a workspace MP4 from 75 KB to 16 MB, 3 seconds to 30 minutes. LinkedIn checks processing before publication. Reconnect if authorization expires before your schedule." : "Upload one JPEG or PNG up to 5 MB, or leave media empty for a text post. Uploads stay private to this workspace until dispatch. LinkedIn may continue processing an accepted photo post."
                  : videoPost ? "Upload an MP4 up to 16 MB or paste a public HTTPS link to an MP4. A video is required to schedule or publish."
                  : <>Choose a JPEG or PNG up to 5 MB or paste a public image URL. {selectsInstagram && "Instagram needs a JPEG to publish."}</>}
              </p>
              {upload && <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-[var(--nx-text)]">
                <span className="min-w-0 break-all">{upload.file.name}</span>
                <button type="button" className={button} disabled={Boolean(busy)} onClick={() => changeMedia(emptyMedia)}>Remove {mediaLabel}</button>
              </div>}
              {savedMediaAvailable && <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--nx-text)]"><span>{editing!.mediaUrls.length} saved {mediaLabel} attachment{editing!.mediaUrls.length === 1 ? "" : "s"}</span><button type="button" className={button} disabled={Boolean(busy)} onClick={() => changeMedia(emptyMedia)}>Remove saved media</button></div>}
              {videoPost && <VideoPreview file={upload?.file} url={mediaUrl} />}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-[var(--nx-text)]">Delivery</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {([["DRAFT", "Save as draft", "Keep editing before publication."], ["SCHEDULE", "Schedule for later", "Choose a future date and time."], ["NOW", "Post immediately", "Publish only when you submit."]] as const).map(([value, label, description]) => <label key={value} className={`flex min-w-0 cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm text-[var(--nx-text)] ${delivery === value ? "border-[var(--nx-brand)] bg-[var(--nx-brand-soft)]" : "border-[var(--nx-border)] bg-[var(--nx-surface)]"}`}>
                  <input type="radio" name="social-delivery" aria-label={label} className="mt-1 shrink-0" checked={delivery === value} disabled={Boolean(busy)} onChange={() => { setDelivery(value); if (value !== "SCHEDULE") setScheduledAt(""); }} />
                  <span className="min-w-0"><span className="block font-semibold">{label}</span><span className="mt-1 block text-xs leading-5 text-[var(--nx-muted)]">{description}</span></span>
                </label>)}
              </div>
            </fieldset>
            <label className="grid max-w-sm gap-1 text-sm font-medium text-[var(--nx-text)]">Schedule for
              <input ref={scheduleInput} type="datetime-local" className={field} value={scheduledAt} disabled={Boolean(busy)} aria-describedby="social-schedule-help" onChange={e => { setScheduledAt(e.target.value); setDelivery(e.target.value ? "SCHEDULE" : "DRAFT"); }} />
            </label>
            <p id="social-schedule-help" className="text-xs text-[var(--nx-muted)]">Time zone: {browserZone} (your browser). Choose a future time. Clear the schedule to save an unscheduled draft.</p>
            {scheduledAt && <button type="button" className={button} disabled={Boolean(busy)} onClick={() => { setScheduledAt(""); setDelivery("DRAFT"); setDirty(true); }}>Clear schedule</button>}
            <button type="submit" className={primaryButton} disabled={Boolean(busy)}>
              {busy === "upload" ? `Uploading ${mediaLabel}…` : busy === "save" ? "Saving…" : delivery === "NOW" ? "Publish post" : editing ? scheduledAt ? "Save schedule" : "Save changes" : scheduledAt ? "Schedule post" : "Save draft"}
            </button>
          </form>
          <aside aria-label="Post appearance" className="min-w-0 xl:sticky xl:top-6">
            <h3 className="mb-3 text-sm font-semibold text-[var(--nx-text)]">Platform preview</h3>
            <SocialPlatformPreview caption={caption} title={title} mediaUrl={!videoPost ? imagePreviewUrl : null} imageFile={!videoPost ? upload?.file : undefined} video={videoPost} targets={selectedAccounts} />
          </aside>
          </div>
        </section>
        <section aria-labelledby="social-accounts-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="social-accounts-heading" className="scroll-mt-20 text-lg font-semibold text-[var(--nx-text)]">Accounts</h2>
            <div className="flex flex-wrap gap-2">
              {oauthPlatforms.map(platform => <div key={platform} className="max-w-xs space-y-1"><button type="button" className={button} disabled={Boolean(busy) || oauthEnabled[platform] !== true} aria-describedby={oauthEnabled[platform] !== true ? `${platform.toLowerCase()}-connection-readiness` : undefined} onClick={() => connectOAuth(platform)}>
                {busy === platform ? "Opening sign-in…" : `Connect ${oauthProviders[platform].label}`}
              </button>{oauthEnabled[platform] !== true && <p id={`${platform.toLowerCase()}-connection-readiness`} role="status" className="text-xs leading-5 text-[var(--nx-muted)]">{oauthEnabled[platform] === false ? `${oauthProviders[platform].label} sign-in is not enabled for this installation. Ask your administrator to review its OAuth and feature setup.` : `${oauthProviders[platform].label} sign-in availability could not be checked. Refresh this page to retry.`}</p>}</div>)}
            </div>
          </div>
          {availablePlatforms.length > 0 && <MetaPublishingConnect platforms={availablePlatforms} returnTo="social" onConnected={() => refresh()} disabled={Boolean(busy)} beforeStart={() => !dirty || window.confirm("Leave unsaved post changes and open Meta sign-in? Save your draft first to keep it.")} />}
          {availablePlatforms.length > 0 && <details ref={advancedConnection} className={`${panel} p-4`}>
            <summary className="cursor-pointer text-sm font-semibold text-[var(--nx-text)]">Advanced manual connection</summary>
            <p className="my-3 text-sm text-[var(--nx-muted)]">Use a provider account ID and token if you already manage your own Meta credentials. Meta permissions and account eligibility still apply.</p>
            {!connection && <button type="button" className={button} disabled={Boolean(busy)} onClick={() => openConnection()}>Connect account</button>}
          {connection && (
            <form aria-label="Publishing connection" onSubmit={saveConnection} className={`${panel} grid gap-3 p-4 sm:grid-cols-2`}>
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Platform
                <select className={`${field} nx-workspace-select`} value={connection.platform} disabled={Boolean(connection.savedAccount)}
                  onChange={e => setConnection({ ...connection, platform: e.target.value as PublishPlatform })}>
                  {availablePlatforms.map(platform => <option key={platform} value={platform}>{labelFor(platform)}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Account handle
                <input className={field} required maxLength={120} value={connection.handle} readOnly={Boolean(connection.savedAccount)}
                  onChange={e => setConnection({ ...connection, handle: e.target.value })} />
              </label>
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">
                {connection.platform === "FACEBOOK" ? "Facebook Page ID" : "Instagram account ID"}
                <input className={field} required maxLength={200} value={connection.externalId}
                  onChange={e => setConnection({ ...connection, externalId: e.target.value })} />
              </label>
              <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Access token
                <input className={field} type="password" autoComplete="off" maxLength={4096} required={!connection.savedAccount?.hasToken}
                  placeholder={connection.savedAccount?.hasToken ? "Leave blank to keep the saved token" : undefined} value={connection.accessToken}
                  onChange={e => setConnection({ ...connection, accessToken: e.target.value })} />
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <button type="submit" className={primaryButton} disabled={Boolean(busy)}>
                  {busy === "connect" ? "Saving…" : "Save connection"}
                </button>
                <button type="button" className={button} disabled={Boolean(busy)} onClick={() => setConnection(null)}>Cancel</button>
              </div>
            </form>
          )}
          </details>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {accounts.map(account => {
              const oauth = isOAuthPlatform(account.platform) ? account.platform : null;
              const supported = isPublishPlatform(account.platform) || (oauth && oauthEnabled[oauth]);
              const canEdit = availablePlatforms.some(platform => platform === account.platform);
              return (
                <article key={account.id} className={`${panel} min-w-0 p-4`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm text-[var(--nx-muted)]">{labelFor(account.platform)}</p>
                      <h3 className="break-all font-semibold text-[var(--nx-text)]">{account.handle}</h3>
                    </div>
                    <StatusBadge status={account.status} />
                  </div>
                  {!supported ? <p className="mt-2 text-sm text-[var(--nx-muted)]">Publishing is unavailable for this platform.</p>
                    : (!account.hasToken || !account.externalId) && <p className="nx-action-danger mt-2 text-sm">{oauth ? `Reconnect this account through ${oauthProviders[oauth].label}.` : "Add the account ID and token to publish."}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canEdit && (
                      <button type="button" className={button} disabled={Boolean(busy)} onClick={() => openConnection(account)}>Edit connection</button>
                    )}
                    {(!oauth || account.status === "CONNECTED" || oauthEnabled[oauth]) && (
                      <button type="button" className={button} disabled={Boolean(busy) || Boolean(!oauth && supported && !canEdit && account.status !== "CONNECTED")}
                        onClick={() => {
                          if (oauth && account.status !== "CONNECTED") connectOAuth(oauth);
                          else void perform(account.id, async () => {
                            await api.patch(`${apiBase}/accounts/${encodeURIComponent(account.id)}`, { status: account.status === "CONNECTED" ? "DISCONNECTED" : "CONNECTED" });
                          });
                        }}>
                        {account.status === "CONNECTED" ? "Disconnect" : oauth ? `Reconnect ${oauthProviders[oauth].label}` : "Reconnect"}
                      </button>
                    )}
                    <button type="button" className={button} disabled={Boolean(busy)} onClick={() => {
                      if (window.confirm("Remove this account?")) void perform(account.id, async () => {
                        await api.delete(`${apiBase}/accounts/${encodeURIComponent(account.id)}`);
                      });
                    }}>Remove</button>
                  </div>
                </article>
              );
            })}
            {data && accounts.length === 0 && <p className="nx-status-danger rounded-xl border p-4 text-sm font-medium sm:col-span-2">No publishing accounts connected.</p>}
          </div>
        </section>
      </>}
      {preview && <SocialPostPreviewDialog post={preview} busy={Boolean(busy)} close={() => setPreview(null)} edit={() => { const post = preview; setPreview(null); void openPost(post, "edit"); }} clone={() => { const post = preview; setPreview(null); void duplicatePost(post); }} />}
    </div>
  );
}
