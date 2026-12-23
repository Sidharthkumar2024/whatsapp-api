import profiles from "../../eas.json";
import { isMetaSocialPublicEnabled } from "./metaPublicAvailability";

it.each(["false", "FALSE", " false "])("hides deferred Meta social entry points only for explicit false (%s)", value => {
  expect(isMetaSocialPublicEnabled(value)).toBe(false);
});

it.each(["", " ", "true", "0", "no"])("preserves legacy visibility for other public flag values (%s)", value => {
  expect(isMetaSocialPublicEnabled(value)).toBe(true);
});

it("uses the WhatsApp-first projection for preview and production profiles without changing the development profile", () => {
  expect(profiles.build.preview.env.EXPO_PUBLIC_META_SOCIAL_PUBLIC_ENABLED).toBe("false");
  expect(profiles.build.production.env.EXPO_PUBLIC_META_SOCIAL_PUBLIC_ENABLED).toBe("false");
  expect(profiles.build["preview-device"].extends).toBe("preview");
  expect(profiles.build.development.env).toEqual({ APP_ENV: "development" });
});
