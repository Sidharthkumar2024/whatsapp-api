import { NEXADLY_ORIGINS, platformOriginsFor } from "../../../../packages/shared/src/nextedlyOrigins";

const LOCAL_API = /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2):(?:3001|3201)\/?$/;

export function resolveAuthWebLinks(apiBase: string, development: boolean) {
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
