const path = require("path");

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Dev only: lets http://127.0.0.1:3000 load dev assets, so a partner
  // custom domain can be tried locally by pointing a Domain row at 127.0.0.1.
  allowedDevOrigins: ["127.0.0.1"],
  // Next 16 no longer runs ESLint as part of `next build`; lint remains a
  // separate repository verification step.
  // Emit a self-contained runtime bundle under .next/standalone for the
  // production Docker image. Slashes the runtime layer from ~500MB to ~150MB
  // by skipping node_modules and dev deps.
  output: "standalone",
  // The Dockerfile copies the build context relative to the monorepo root;
  // tell Next where the workspace root lives so it traces correctly.
  outputFileTracingRoot: path.join(__dirname, "../../"),
  transpilePackages: ["@nexaflow/shared", "@nexaflow/ui"],
  async redirects() {
    return [
      { source: "/feature-preview/:path*", destination: "/dashboard", permanent: false },
      { source: "/reports", destination: "/reports/overview", permanent: false },
      { source: "/whatsapp-api", destination: "/platform-settings", permanent: false },
    ];
  },
  webpack: (config) => {
    config.resolve = config.resolve || {};
    config.resolve.modules = [
      path.resolve(__dirname, "node_modules"),
      ...(config.resolve.modules || []),
    ];
    return config;
  },
  // CDN cache headers (T-113). Hashed build assets are immutable; the
  // marketing root is stable enough to edge-cache with revalidation;
  // public image/text files cache for an hour. Auth-gated dashboard
  // pages intentionally stay uncached (no header → Next default).
  //
  // Production only: in `next dev`, chunk filenames under /_next/static are
  // STABLE (not content-hashed), so `immutable` makes the browser pin a stale
  // page.js for a year — surviving server restarts and `.next` wipes. That
  // turns any transient compile error into a permanently broken route until a
  // manual cache bust. Skip these headers in dev; they only matter behind a CDN.
  async headers() {
    if (process.env.NODE_ENV !== "production") {
      return [];
    }
    return [
      {
        // Other websites must not show our pages inside a hidden frame
        // (clickjacking). Our own portals preview each other, so they may.
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'self' https://*.nexadly.com",
          },
        ],
      },
      {
        source: "/_next/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/_next/image/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
      {
        source: "/",
        headers: [
          {
            key: "Cache-Control",
            value: "public, s-maxage=300, stale-while-revalidate=86400",
          },
        ],
      },
      {
        // A group, not {a,b}: Next never matched the brace form, so every
        // picture and video was checked with the server again on each visit.
        source: "/:path*\\.(png|jpg|jpeg|gif|webp|svg|ico|mp4|vtt)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
