import os from "node:os";
import { readFileSync, statfsSync } from "node:fs";
import { prisma } from "@nexaflow/db";
import { pingRedis } from "../lib/redis";
import { isRealtimeAttached, realtimeConnectionCount } from "../lib/realtime";

type Severity = "info" | "warning" | "critical";

function percent(used: number, total: number): number {
  return total > 0 ? Math.round((used / total) * 1000) / 10 : 0;
}

function readCgroupNumber(path: string): number | null {
  try {
    const raw = readFileSync(path, "utf8").trim();
    if (!raw || raw === "max") return null;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function memorySnapshot() {
  const cgroupLimit = readCgroupNumber("/sys/fs/cgroup/memory.max");
  const cgroupUsed = readCgroupNumber("/sys/fs/cgroup/memory.current");
  const hostTotal = os.totalmem();
  const hostUsed = hostTotal - os.freemem();
  const useCgroup = Boolean(cgroupLimit && cgroupUsed && cgroupLimit! < hostTotal * 4);
  const totalBytes = useCgroup ? cgroupLimit! : hostTotal;
  const usedBytes = useCgroup ? cgroupUsed! : hostUsed;
  return {
    source: useCgroup ? "container" : "host",
    totalBytes,
    usedBytes,
    usagePercent: percent(usedBytes, totalBytes),
    processRssBytes: process.memoryUsage().rss,
    processHeapUsedBytes: process.memoryUsage().heapUsed,
  };
}

export function diskSnapshot(path = process.env.SERVER_STORAGE_PATH || "/") {
  const stats = statfsSync(path);
  const totalBytes = Number(stats.blocks) * Number(stats.bsize);
  const availableBytes = Number(stats.bavail) * Number(stats.bsize);
  const usedBytes = Math.max(0, totalBytes - availableBytes);
  return { path, totalBytes, usedBytes, availableBytes, usagePercent: percent(usedBytes, totalBytes) };
}

function postureChecks() {
  return [
    {
      key: "production-mode",
      label: "Production runtime",
      ok: process.env.NODE_ENV === "production",
      detail: process.env.NODE_ENV === "production" ? "NODE_ENV=production" : "Run production with NODE_ENV=production.",
    },
    {
      key: "wallet-billing",
      label: "Wallet billing enforcement",
      ok: process.env.WALLET_BILLING_ENABLED === "true",
      detail: process.env.WALLET_BILLING_ENABLED === "true" ? "Paid sends are enforced." : "WALLET_BILLING_ENABLED is not enabled.",
    },
    {
      key: "token-encryption",
      label: "Secret encryption key",
      ok: Boolean(process.env.TENANT_TOKEN_ENCRYPTION_KEY),
      detail: "Checks presence only; secret values are never returned.",
    },
    {
      key: "trusted-proxy",
      label: "Trusted proxy boundary",
      ok: Boolean(process.env.TRUST_PROXY && process.env.TRUST_PROXY !== "0"),
      detail: process.env.TRUST_PROXY && process.env.TRUST_PROXY !== "0"
        ? `Configured for ${process.env.TRUST_PROXY} reverse-proxy hop(s).`
        : "Direct mode: forwarded client-IP headers are not trusted.",
    },
    {
      key: "meta-signature",
      label: "Meta webhook signature",
      ok: Boolean(process.env.META_APP_SECRET && !process.env.META_APP_SECRET.startsWith("your_")),
      detail: "Production webhooks fail closed when a real Meta app secret is configured.",
    },
  ];
}

export async function getServerSecuritySnapshot() {
  const now = new Date();
  const since15m = new Date(now.getTime() - 15 * 60 * 1000);
  const since24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const memory = memorySnapshot();
  const disk = diskSnapshot();
  const [db, redis, securityRows] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
    pingRedis(),
    prisma.securitySignal.groupBy({
      by: ["kind", "ipAddress", "route"],
      where: {
        kind: { in: ["LOGIN_FAILURE", "RATE_LIMIT_BLOCK"] },
        lastSeenAt: { gte: since24h },
      },
      _sum: { hitCount: true },
      _max: { lastSeenAt: true },
      orderBy: { _sum: { hitCount: "desc" } },
      take: 20,
    }),
  ]);

  const suspicious = [
    ...securityRows.filter((row) => {
      const threshold = row.kind === "LOGIN_FAILURE" ? 5 : 3;
      return (row._sum.hitCount ?? 0) >= threshold;
    }).map((row) => ({
      kind: row.kind === "LOGIN_FAILURE" ? "Failed logins" : "Rate-limit blocks",
      ipAddress: row.ipAddress,
      route: row.route,
      hits: row._sum.hitCount ?? 0,
      lastSeenAt: row._max.lastSeenAt?.toISOString() ?? null,
      severity: ((row._sum.hitCount ?? 0) >= (row.kind === "LOGIN_FAILURE" ? 20 : 50)
        ? "critical"
        : "warning") as Severity,
    })),
  ].sort((a, b) => b.hits - a.hits).slice(0, 25);

  const alerts: Array<{ severity: Severity; title: string; detail: string }> = [];
  if (memory.usagePercent >= 90) alerts.push({ severity: "critical", title: "Memory pressure", detail: `${memory.usagePercent}% memory is in use.` });
  else if (memory.usagePercent >= 75) alerts.push({ severity: "warning", title: "Memory usage elevated", detail: `${memory.usagePercent}% memory is in use.` });
  if (disk.usagePercent >= 90) alerts.push({ severity: "critical", title: "Storage almost full", detail: `${disk.usagePercent}% of ${disk.path} is in use.` });
  else if (disk.usagePercent >= 80) alerts.push({ severity: "warning", title: "Storage usage elevated", detail: `${disk.usagePercent}% of ${disk.path} is in use.` });
  if (!db || !redis) alerts.push({ severity: "critical", title: "Dependency unavailable", detail: `${!db ? "Postgres " : ""}${!redis ? "Redis" : ""} health check failed.` });
  if (suspicious.length) alerts.push({ severity: "warning", title: "Suspicious request activity", detail: `${suspicious.length} IP/route pattern(s) crossed the evidence threshold in the last 24 hours.` });

  return {
    checkedAt: now.toISOString(),
    uptime: { processSeconds: Math.floor(process.uptime()), hostSeconds: Math.floor(os.uptime()) },
    runtime: { node: process.version, pid: process.pid, platform: `${process.platform}/${process.arch}`, cpuCount: os.cpus().length, loadAverage: os.loadavg() },
    memory,
    disk,
    connections: { realtimeClients: realtimeConnectionCount(), realtimeAttached: isRealtimeAttached(), postgres: db, redis },
    posture: postureChecks(),
    suspicious,
    alerts,
    windows: { suspiciousSince: since24h.toISOString(), activeSince: since15m.toISOString() },
    note: "Metrics describe the current API host/container. Network-edge and kernel-wide connection visibility requires a node exporter or cloud agent.",
  };
}
