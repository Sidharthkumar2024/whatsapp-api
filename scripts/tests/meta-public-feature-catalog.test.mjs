import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "package.json"));
const ts = require("typescript"), React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const flag = "NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED";
const catalog = "apps/web/src/components/marketing/data.tsx";
const detail = "apps/web/app/features/[slug]/page.tsx";

// Render the actual directory/detail JSX and its catalog. Replace app chrome,
// framework navigation and unrelated inventories only; no browser or API call.
function fixture(value, whatsappPaused = false) {
  delete process.env[flag];
  delete process.env.NEXT_PUBLIC_META_WHATSAPP_SIGNUP_PUBLIC_ENABLED;
  if (value !== undefined) process.env[flag] = value;
  if (whatsappPaused) process.env.NEXT_PUBLIC_META_WHATSAPP_SIGNUP_PUBLIC_ENABLED = "false";
  const cache = new Map();
  const mocks = new Map([
    ["apps/web/src/components/marketing/MarketingShell.tsx", {
      MarketingPageShell: ({ children }) => React.createElement("main", null, children),
      SectionHeader: ({ title, description }) => React.createElement("section", null, React.createElement("h2", null, title), description),
      CheckList: ({ items }) => React.createElement("ul", null, items.map(item => React.createElement("li", { key: item }, item))),
    }],
    ["apps/web/src/components/marketing/ProductMockup.tsx", { CompactProductPreview: () => null }],
    ["apps/web/src/components/marketing/PublicStructuredData.tsx", { PublicBreadcrumbs: () => null }],
    ["apps/web/src/components/marketing/MobileInboxPreview.tsx", { MobileInboxPreview: () => null }],
    ["apps/web/src/lib/publicSeo.ts", {
      publicPageMetadata: (pathname, title, description) => ({ title, description, alternates: { canonical: pathname } }),
      PUBLIC_STATIC_PATHS: ["/", "/features"], publicPageUrl: pathname => "https://public.example.test" + pathname,
    }],
    ["apps/web/src/components/marketing/industries.tsx", { INDUSTRIES: [] }],
    ["apps/web/app/learn/guides.ts", { LEARN_GUIDES: [] }],
  ]);
  function load(relative) {
    const filename = path.resolve(root, relative), name = path.relative(root, filename);
    if (mocks.has(name)) return mocks.get(name);
    if (cache.has(filename)) return cache.get(filename).exports;
    const mod = new Module(filename); cache.set(filename, mod);
    mod.paths = Module._nodeModulePaths(path.dirname(filename));
    mod.require = spec => {
      if (spec === "next/link") return ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children);
      if (spec === "@nexaflow/shared") return { NEXADLY_ORIGINS: { api: "https://api.example.test" } };
      if (spec === "next/navigation") return { notFound() { throw new Error("Feature not found"); } };
      if (!spec.startsWith(".")) return createRequire(filename)(spec);
      const target = path.resolve(path.dirname(filename), spec);
      const resolved = [target, target + ".ts", target + ".tsx"].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
      assert.ok(resolved, "Local import exists: " + spec);
      return load(path.relative(root, resolved));
    };
    const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    mod._compile(output, filename);
    return mod.exports;
  }
  return { load };
}

for (const value of ["false", " FALSE "]) {
  test("paused public catalog removes Meta promises from rendered directory and channels: " + value, async () => {
    const f = fixture(value);
    const directory = renderToStaticMarkup(React.createElement(f.load("apps/web/app/features/page.tsx").default));
    assert.doesNotMatch(directory, /Instagram|Facebook|Messenger|Comment to DM|Social Publishing|features\/(social|comment-to-dm)/);
    const page = f.load(detail);
    const html = renderToStaticMarkup(await page.default({ params: Promise.resolve({ slug: "channels" }) }));
    assert.doesNotMatch(html, /Instagram|Facebook|Messenger|social publishing/i);
    for (const word of ["WhatsApp", "website", "YouTube", "email campaigns", "SMS"]) assert.match(html, new RegExp(word));
    const metadata = await page.generateMetadata({ params: Promise.resolve({ slug: "channels" }) });
    assert.doesNotMatch(JSON.stringify(metadata), /Instagram|Facebook|Messenger/);
    assert.match(metadata.description, /WhatsApp and website/);
  });
}

test("paused Meta-only public details, static params and sitemap are not advertised", async () => {
  const f = fixture("false"), page = f.load(detail);
  const params = page.generateStaticParams();
  assert.ok(params.some(item => item.slug === "channels"));
  for (const slug of ["social", "comment-to-dm"]) {
    assert.ok(!params.some(item => item.slug === slug));
    assert.deepEqual(await page.generateMetadata({ params: Promise.resolve({ slug }) }), {});
    await assert.rejects(() => page.default({ params: Promise.resolve({ slug }) }), /Feature not found/);
  }
  const urls = f.load("apps/web/app/sitemap.ts").default().map(item => item.url);
  assert.ok(urls.includes("https://public.example.test/features/channels"));
  assert.ok(!urls.some(url => /\/features\/(social|comment-to-dm)$/.test(url)));
});

for (const value of [undefined, "", "true"]) {
  test("legacy or explicitly enabled catalog keeps original Meta pages: " + String(value), async () => {
    const f = fixture(value), pages = f.load(catalog).featurePages;
    assert.ok(pages.social && pages["comment-to-dm"]);
    const html = renderToStaticMarkup(await f.load(detail).default({ params: Promise.resolve({ slug: "channels" }) }));
    assert.match(html, /Instagram/); assert.match(html, /Facebook/); assert.match(html, /social publishing/);
    assert.ok(f.load(detail).generateStaticParams().some(item => item.slug === "social"));
  });
}

test("WhatsApp onboarding pause alone does not remove social feature descriptions", () => {
  const pages = fixture(undefined, true).load(catalog).featurePages;
  assert.ok(pages.social && pages["comment-to-dm"]);
  assert.match(pages.channels.intro, /Instagram/);
});


test("actual mobile page promotes028 preview, keeps notification setup and iPhone preparation truthful", () => {
  const f = fixture("false");
  const links = f.load("apps/web/src/lib/portalLinks.ts");
  assert.equal(links.ANDROID_PREVIEW_VERSION, "0.2.8");
  assert.equal(links.ANDROID_PREVIEW_APK_URL, "https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.8.apk");
  const page = f.load("apps/web/app/mobile/page.tsx");
  const html = renderToStaticMarkup(React.createElement(page.default));
  assert.match(html, /href="https:\/\/whatsapp\.nexadly\.com\/downloads\/Nexa-Flow-Preview-0\.2\.8\.apk"/);
  assert.match(html, /Download Android preview/); assert.match(html, /Android preview 0\.2\.8/);
  assert.doesNotMatch(html, /Nexa-Flow-Preview-0\.2\.[67]\.apk/);
  assert.match(html, /choose Set up alerts and allow notifications/);
  assert.match(html, /The native iPhone app is not available for download yet/);
  assert.doesNotMatch(html, /href="[^"\s]*(apps\.apple\.com|testflight\.apple\.com)/);
  assert.equal(page.metadata.alternates.canonical, "/mobile");
  assert.match(page.metadata.description, /Android preview/);
  assert.match(page.metadata.description, /check availability of the iPhone app/);
});
