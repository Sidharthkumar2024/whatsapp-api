import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { z } from "zod";
import sharp from "sharp";
import { prisma, type Prisma } from "@nexaflow/db";
import { logger } from "../lib/logger";
import { requestPublicBytes } from "./flow/flowHttp";
import { readPartnerAndroidBuildConfig } from "./partnerAndroidBuildConfig";
import { provisionPartnerAndroidFirebase } from "./partnerAndroidFirebase.service";
import { reconcilePendingPartnerAndroidOrders } from "./partnerAndroidPurchase.service";
import { reconcilePendingPartnerWalletTopUps } from "./partnerWalletTopUp.service";

type BuildConfig = NonNullable<ReturnType<typeof readPartnerAndroidBuildConfig>>;
const MAX_APK_BYTES = 220 * 1024 * 1024;
const RUN_LIMIT_MS = 40 * 60000;
const LEASE_MS = RUN_LIMIT_MS + 10 * 60000;
const MAX_ATTEMPTS = 5;
const BUILD_INTERVAL_MS = 25000;
const hexDigest = z.string().regex(/^[a-f0-9]{64}$/);

interface DomainSnapshot {
  brandDomainId: string;
  brandDomain: string;
  tenantId: string;
}

export function partnerAndroidVerifiedDomainWhere(snapshot: DomainSnapshot): Prisma.DomainWhereInput {
  return {
    id: snapshot.brandDomainId, domain: snapshot.brandDomain, tenantId: snapshot.tenantId,
    portalType: "CUSTOMER", status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE",
    tenant: { type: "WHITE_LABEL", status: "ACTIVE", domainAsleepSince: null },
  };
}

async function readBrandedIcon(url: string | null | undefined): Promise<string | undefined> {
  if (!url) return;
  const image = await requestPublicBytes(url, {
    method: "GET", headers: { accept: "image/png,image/jpeg,image/webp" },
    signal: AbortSignal.timeout(10000), maxResponseBytes: 2 * 1024 * 1024, httpsOnly: true,
  });
  if (image.status !== 200 || !image.body || !/^image\/(png|jpe?g|webp)(?:;|$)/i.test(image.contentType)) {
    throw new Error("Partner logo is unavailable or has an unsupported format.");
  }
  const png = await sharp(image.body, { limitInputPixels: 16e6, failOn: "error" })
    .rotate().resize(512, 512, { fit: "contain", background: "#ffffffff" }).png().toBuffer();
  if (png.length > 2 * 1024 * 1024) throw new Error("Partner logo is too large.");
  return png.toString("base64");
}

function buildBrandText(value: string, max: number): string {
  return [...value.replace(/[\u0000-\u001f\u007f]/g, " ").trim()].slice(0, max).join(""); // eslint-disable-line no-control-regex -- control characters are matched on purpose
}

async function claimBuild() {
  const now = new Date();
  const eligible = {
    OR: [{ status: "QUEUED", nextAttemptAt: { lte: now } }, { status: "BUILDING", leaseUntil: { lt: now } }],
    order: { status: "PAID" },
  } satisfies Prisma.PartnerAndroidBuildWhereInput;
  await prisma.partnerAndroidBuild.updateMany({
    where: { ...eligible, attempts: { gte: MAX_ATTEMPTS } },
    data: { status: "FAILED", leaseUntil: null, leaseToken: null, failureMessage: "Build could not be completed after automatic retries." },
  });
  const candidate = await prisma.partnerAndroidBuild.findFirst({
    where: { ...eligible, attempts: { lt: MAX_ATTEMPTS } },
    orderBy: [{ nextAttemptAt: "asc" }, { id: "asc" }],
    include: { order: { select: { createdByUserId: true } } },
  });
  if (!candidate) return null;
  const leaseToken = randomUUID();
  const proof = await prisma.partnerAndroidBuild.updateMany({
    where: { ...eligible, id: candidate.id, attempts: candidate.attempts },
    data: {
      status: "BUILDING", attempts: { increment: 1 }, leaseToken, leaseUntil: new Date(now.getTime() + LEASE_MS),
      failureMessage: null,
    },
  });
  return proof.count === 1 ? { ...candidate, leaseToken, attempts: candidate.attempts + 1 } : null;
}

async function saveVerifiedArtifact(
  response: Response,
  target: { directory: string; artifactFile: string; packageName: string; versionCode: number },
) {
  const sha256 = hexDigest.parse(response.headers.get("x-apk-sha256"));
  const signerSha256 = hexDigest.parse(response.headers.get("x-apk-signer-sha256"));
  const size = Number(response.headers.get("content-length"));
  if (!response.body || response.headers.get("content-type") !== "application/vnd.android.package-archive" ||
      response.headers.get("x-android-package") !== target.packageName ||
      response.headers.get("x-android-version-code") !== String(target.versionCode) ||
      !Number.isSafeInteger(size) || size < 1024 || size > MAX_APK_BYTES) {
    await response.body?.cancel();
    throw new Error("Android runner returned unexpected artifact metadata.");
  }

  await mkdir(target.directory, { mode: 0o750, recursive: true });
  const file = join(target.directory, target.artifactFile);
  const partial = `${file}.partial`;
  const hash = createHash("sha256");
  let bytes = 0;
  let prefix = Buffer.alloc(0);
  const verify = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > size) return callback(new Error("Android artifact exceeds declared size."));
      if (prefix.length < 4) prefix = Buffer.concat([prefix, chunk.subarray(0, 4 - prefix.length)]);
      hash.update(chunk);
      return callback(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>),
      verify, createWriteStream(partial, { flags: "wx", mode: 0o640 }));
    if (bytes !== size || hash.digest("hex") !== sha256 || !prefix.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
      throw new Error("Android artifact verification failed.");
    }
    await rename(partial, file);
    return { size, sha256, signerSha256 };
  } finally {
    await rm(partial, { force: true });
  }
}

async function runClaim(build: NonNullable<Awaited<ReturnType<typeof claimBuild>>>, config: BuildConfig) {
  const owner = { id: build.id, status: "BUILDING" as const, leaseToken: build.leaseToken };
  const artifactFile = `${build.id}-${build.leaseToken}.apk`;
  let published = false;
  try {
    const domain = await prisma.domain.findFirst({
      where: partnerAndroidVerifiedDomainWhere(build),
      select: { domain: true, tenant: { select: { name: true, branding: true } } },
    });
    if (!domain) throw new Error("The paid order's verified branded domain is unavailable.");
    const branding = domain.tenant.branding;
    const appName = buildBrandText(branding?.brandName || domain.tenant.name, 45) || "Partner Inbox";
    const packageName = build.androidPackage ?? `app.branded.p${createHash("sha256").update(build.tenantId).digest("hex").slice(0, 24)}`;
    const versionCode = build.versionCode;
    const manifest = {
      appName, packageName, versionName: `1.0.${versionCode - 1}`, versionCode,
      brandColor: /^#[a-f0-9]{6}$/i.test(branding?.primaryColor ?? "") ? branding!.primaryColor : "#34571b",
      welcomeText: buildBrandText(branding?.loginSubtitle || "", 120) || "Manage your customer conversations.",
      apiOrigin: config.apiOrigin, portalOrigin: `https://${domain.domain}`,
      ...(build.artifactSignerSha256 && { signerSha256: build.artifactSignerSha256 }),
    };
    const [firebaseClientConfig, iconPng] = await Promise.all([
      provisionPartnerAndroidFirebase(config.provisioner, manifest),
      readBrandedIcon(branding?.logoSquareUrl || branding?.logoUrl),
    ]);
    const response = await fetch(`${config.runnerOrigin}/v1/build`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.runnerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ buildId: build.id, manifest, firebaseClientConfig, iconPng }),
      redirect: "error", signal: AbortSignal.timeout(RUN_LIMIT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Android runner rejected build with HTTP ${response.status}.`);
    }
    const artifact = await saveVerifiedArtifact(response, { directory: config.artifactDir, artifactFile, packageName, versionCode });
    if (build.artifactSignerSha256 && artifact.signerSha256 !== build.artifactSignerSha256) {
      throw new Error("Android APK signature does not match the last published release.");
    }
    published = await prisma.$transaction(async (tx) => {
      if (!await tx.domain.findFirst({ where: partnerAndroidVerifiedDomainWhere(build), select: { id: true } })) {
        throw new Error("Branded domain changed before the verified APK could be published.");
      }
      const result = await tx.partnerAndroidBuild.updateMany({
        where: owner,
        data: {
          status: "PUBLISHED", publishedAt: new Date(), artifactFile, artifactSha256: artifact.sha256,
          artifactSignerSha256: artifact.signerSha256,
          artifactBytes: artifact.size, androidPackage: packageName, leaseToken: null, leaseUntil: null,
        },
      });
      if (!result.count) return false;
      const partnerUser = await tx.user.findFirst({
        where: { id: build.order.createdByUserId, tenantId: build.tenantId, status: "ACTIVE" }, select: { id: true },
      });
      if (partnerUser) await tx.notification.create({
        data: {
          tenantId: build.tenantId, userId: partnerUser.id, type: "PARTNER_ANDROID_PUBLISHED",
          title: "Your branded Android app is ready", body: "Customers can now download the signed APK from your branded website.",
          linkUrl: "/partner/android-app",
        },
      });
      return true;
    });
  } catch (error) {
    const retry = build.attempts < MAX_ATTEMPTS;
    logger.warn({ buildId: build.id, attempt: build.attempts, reason: error instanceof Error ? error.name : "BuildError" }, "Partner Android build did not complete");
    await prisma.partnerAndroidBuild.updateMany({
      where: owner,
      data: {
        status: retry ? "QUEUED" : "FAILED",
        nextAttemptAt: new Date(Date.now() + 30000 * 2 ** build.attempts), leaseToken: null, leaseUntil: null,
        failureMessage: retry
          ? "The build did not complete. It will retry on the same paid order."
          : "Build could not be completed after automatic retries. Review your brand and verified domain, then retry.",
      },
    });
  } finally {
    if (!published) await rm(join(config.artifactDir, artifactFile), { force: true });
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
let reconcileTimer: ReturnType<typeof setInterval> | undefined;
let running = false;
let reconciling = false;

export async function processPartnerAndroidBuildOnce(config: BuildConfig): Promise<boolean> {
  const claim = await claimBuild();
  if (!claim) return false;
  await runClaim(claim, config);
  return true;
}

export function startPartnerAndroidBuildWorker(): void {
  if (timer) return;
  const reconcile = async () => {
    if (reconciling) return;
    reconciling = true;
    try {
      const results = await Promise.allSettled([reconcilePendingPartnerAndroidOrders(), reconcilePendingPartnerWalletTopUps()]);
      for (const result of results) {
        if (result.status === "rejected") {
          logger.warn({ reason: result.reason instanceof Error ? result.reason.name : "CheckoutReconciliationError" }, "Partner payment reconciliation failed");
        }
      }
    } finally {
      reconciling = false;
    }
  };
  const run = async () => {
    if (running) return;
    const config = readPartnerAndroidBuildConfig();
    if (!config) return;
    running = true;
    try {
      await processPartnerAndroidBuildOnce(config);
    } catch (error) {
      logger.error({ reason: error instanceof Error ? error.name : "BuildWorkerError" }, "Partner Android build worker failed");
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => void run(), BUILD_INTERVAL_MS);
  reconcileTimer = setInterval(() => void reconcile(), 60000);
  void run();
  void reconcile();
}

export function stopPartnerAndroidBuildWorker(): void {
  if (timer) clearInterval(timer);
  if (reconcileTimer) clearInterval(reconcileTimer);
  timer = undefined;
  reconcileTimer = undefined;
}
