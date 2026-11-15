export interface PublicPortalContent {
  title: string;
  excerpt: string | null;
  body: string | null;
  publishedAt: string | null;
}

export function authExperienceSlug(pathname: string): string {
  if (pathname.startsWith("/signup")) return "auth-signup";
  if (pathname.startsWith("/reset-password")) return "auth-reset-password";
  if (pathname.startsWith("/verify-email")) return "auth-otp";
  if (pathname.startsWith("/login/2fa")) return "auth-otp";
  return "auth-login";
}

export function portalContentOrFallback(
  content: PublicPortalContent | null,
  fallback: PublicPortalContent,
): PublicPortalContent {
  return {
    title: content?.title.trim() || fallback.title,
    excerpt: content?.excerpt?.trim() || fallback.excerpt,
    body: content?.body?.trim() || fallback.body,
    publishedAt: content?.publishedAt ?? null,
  };
}
