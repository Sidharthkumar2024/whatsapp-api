import { NEXADLY_ORIGINS, platformOriginsFor } from "../../../../packages/shared/src/nextedlyOrigins";

const LOCAL_API = /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2):(?:3001|3201)\/?$/;

export function resolveAuthWebLinks(apiBase: string, development: boolean, brandedOrigin?: string) {
  if (brandedOrigin) {
    const portal = new URL(brandedOrigin);
    if (portal.protocol === "https:" && portal.origin === brandedOrigin) {
      return { signup: `${portal.origin}/signup`, resetPassword: `${portal.origin}/reset-password` };
    }
  }
  const localHost = development ? LOCAL_API.exec(apiBase)?.[1] : undefined;
  const localWeb = localHost ? `http://${localHost}:3000` : undefined;
  const apiOrigin = apiBase.replace(/\/$/, "");
  const family = platformOriginsFor(apiOrigin);
  const hosted = family?.api === apiOrigin ? family : NEXADLY_ORIGINS;

  return {
    signup: `${localWeb ?? hosted.signup}/signup`,
    resetPassword: `${localWeb ?? hosted.login}/reset-password`,
  };
}
