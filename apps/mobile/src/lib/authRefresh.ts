const NON_REFRESHABLE_AUTH_ENDPOINT =
  /\/api\/v1\/auth\/(?:login|signup|refresh|logout)(?:[/?#]|$)/i;

export function shouldSkipAuthRefresh(url: string | undefined): boolean {
  return Boolean(url && NON_REFRESHABLE_AUTH_ENDPOINT.test(url));
}
