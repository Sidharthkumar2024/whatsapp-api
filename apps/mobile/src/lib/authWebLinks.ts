import { NEXTEDLY_ORIGINS } from "../../../../packages/shared/src/nextedlyOrigins";

const LOCAL_API = /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2):(?:3001|3201)\/?$/;

export function resolveAuthWebLinks(apiBase: string, development: boolean) {
  const localHost = development ? LOCAL_API.exec(apiBase)?.[1] : undefined;
  const localWeb = localHost ? `http://${localHost}:3000` : undefined;

  return {
    signup: `${localWeb ?? NEXTEDLY_ORIGINS.signup}/signup`,
    resetPassword: `${localWeb ?? NEXTEDLY_ORIGINS.login}/reset-password`,
  };
}
