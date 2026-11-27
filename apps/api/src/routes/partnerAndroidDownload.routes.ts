import { stat } from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import { Router } from "express";
import { prisma } from "@nexaflow/db";
import { resolveCustomerWebOrigin } from "../lib/customerWebOrigin";
import { partnerAndroidVerifiedDomainWhere } from "../services/partnerAndroidBuild.worker";

const router = Router();
const ARTIFACT_FILENAME = /^[a-zA-Z0-9]+-[0-9a-f-]{36}\.apk$/;
const safeHtml = (text: string): string => text.replace(/[&<>"']/g, char => (
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char
));

router.get(["/android", "/android.apk"], async (req, res, next) => {
  try {
    const host = req.get("host")?.toLowerCase();
    const root = process.env.PARTNER_ANDROID_APK_DIR;
    if (!host || !root || !isAbsolute(root)) return res.status(404).end();
    const scope = await resolveCustomerWebOrigin(`https://${host}`);
    if (!scope || !scope.partnerPortal || scope.asleep) return res.status(404).end();
    const build = await prisma.partnerAndroidBuild.findFirst({
      where: {
        tenantId: scope.tenantId, brandDomain: host, status: "PUBLISHED",
        artifactFile: { not: null }, order: { status: "PAID" },
      },
      orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
      select: { artifactFile: true, artifactSha256: true, artifactBytes: true, tenantId: true, brandDomain: true, brandDomainId: true },
    });
    if (!build?.artifactFile || !ARTIFACT_FILENAME.test(build.artifactFile) ||
        !build.artifactSha256 || !/^[a-f0-9]{64}$/.test(build.artifactSha256)) return res.status(404).end();
    const domain = await prisma.domain.findFirst({
      where: partnerAndroidVerifiedDomainWhere(build),
      select: { tenant: { select: { name: true, branding: { select: { brandName: true } } } } },
    });
    if (!domain) return res.status(404).end();
    const file = await stat(join(root, build.artifactFile)).catch(() => null);
    if (!file?.isFile() || file.size !== build.artifactBytes || file.size < 1024) return res.status(404).end();
    res.set("Cache-Control", "private, max-age=60");
    if (req.path.endsWith(".apk")) {
      res.set({
        "Content-Type": "application/vnd.android.package-archive",
        "X-APK-SHA256": build.artifactSha256,
        ETag: `"${build.artifactSha256}"`,
      });
      return res.download(build.artifactFile, "android.apk", { root, dotfiles: "deny", cacheControl: false }, (error) => {
        if (error && !res.headersSent) next(error);
      });
    }
    const name = safeHtml(domain.tenant.branding?.brandName || domain.tenant.name);
    res.type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name} for Android</title><main><h1>${name} for Android</h1><p>Download and install the signed app. Open it and sign in with your existing account.</p><p><a href="/app/android.apk">Download Android APK</a></p><p>SHA-256 <code>${build.artifactSha256}</code></p><p><a href="/login">Sign in in your browser</a></p></main></html>`);
  } catch (error) {
    next(error);
  }
});

export default router;
