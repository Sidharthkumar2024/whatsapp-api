function readBrand(expoConfig: unknown) {
  jest.resetModules();
  jest.doMock("expo-constants", () => ({ __esModule: true, default: { expoConfig } }));
  return require("./appBrand") as typeof import("./appBrand");
}
afterEach(() => { jest.resetModules(); jest.dontMock("expo-constants"); });

it("uses the configured release name and preserves the explicit preview name", () => {
  expect(readBrand({ name: "Nexa Flow" }).MOBILE_DISPLAY_NAME).toBe("Nexa Flow");
  expect(readBrand({ name: "Nexa Flow Preview" }).MOBILE_DISPLAY_NAME).toBe("Nexa Flow Preview");
  expect(readBrand(undefined).MOBILE_DISPLAY_NAME).toBe("Nexa Flow");
});
it("preserves validated partner branding ahead of the shared app name", () => {
  const partnerAndroid = { appName: "Partner Inbox", brandColor: "#006633", portalOrigin: "https://portal.partner.example", apiOrigin: "https://api.partner.example" };
  const brand = readBrand({ name: "Nexa Flow", extra: { partnerAndroid } });
  expect(brand.MOBILE_DISPLAY_NAME).toBe("Partner Inbox");
  expect(brand.PARTNER_APP_BRAND).toEqual(partnerAndroid);
});
it("falls back to the configured app name when the partner origin is unsafe", () => {
  const brand = readBrand({ name: "Nexa Flow", extra: { partnerAndroid: { appName: "Partner Inbox", brandColor: "#006633", portalOrigin: "https://user:secret@portal.partner.example", apiOrigin: "https://api.partner.example" } } });
  expect(brand.PARTNER_APP_BRAND).toBeNull();
  expect(brand.MOBILE_DISPLAY_NAME).toBe("Nexa Flow");
});
