import {
  prisma,
  Prisma,
  TenantType,
  WhiteLabelRemediationStatus,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptTokenIfNeeded, encryptToken } from "../lib/tokenCrypto";
import { checkDomain } from "./domain.service";
import { verifyAndPersistEmailDomain } from "./emailDomain.service";

const CF_BASE = "https://api.cloudflare.com/client/v4";

interface CloudflareEnvelope<T> {
  success?: boolean;
  result?: T;
  errors?: Array<{ code?: number; message?: string }>;
}

interface CloudflareDnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
}

function publicConfig(row: {
  id: string;
  partnerTenantId: string;
  dnsProvider: string;
  apiTokenEncrypted: string | null;
  zoneId: string | null;
  autoRemediation: boolean;
  emailSpfInclude: string | null;
  emailDkimSelector: string | null;
  emailDkimValue: string | null;
  emailDmarcPolicy: string;
  lastTestedAt: Date | null;
  lastError: string | null;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    partnerTenantId: row.partnerTenantId,
    dnsProvider: row.dnsProvider,
    hasApiToken: Boolean(row.apiTokenEncrypted),
    zoneId: row.zoneId,
    autoRemediation: row.autoRemediation,
    emailSpfInclude: row.emailSpfInclude,
    emailDkimSelector: row.emailDkimSelector,
    hasEmailDkimValue: Boolean(row.emailDkimValue),
    emailDmarcPolicy: row.emailDmarcPolicy,
    lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
    lastError: row.lastError,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getWhiteLabelInfrastructureConfig(partnerTenantId: string) {
  const row = await prisma.whiteLabelInfrastructureConfig.findUnique({
    where: { partnerTenantId },
  });
  return row ? publicConfig(row) : null;
}

export async function upsertWhiteLabelInfrastructureConfig(args: {
  partnerTenantId: string;
  actorUserId: string;
  zoneId: string;
  apiToken?: string | null;
  autoRemediation: boolean;
  emailSpfInclude?: string | null;
  emailDkimSelector?: string | null;
  emailDkimValue?: string | null;
  emailDmarcPolicy: "none" | "quarantine" | "reject";
}) {
  const partner = await prisma.tenant.findFirst({
    where: { id: args.partnerTenantId, type: TenantType.WHITE_LABEL },
    select: { id: true },
  });
  if (!partner) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner tenant not found.");
  const existing = await prisma.whiteLabelInfrastructureConfig.findUnique({
    where: { partnerTenantId: partner.id },
  });
  const token =
    args.apiToken === undefined
      ? existing?.apiTokenEncrypted
      : args.apiToken
        ? encryptToken(args.apiToken.trim())
        : null;
  if (args.autoRemediation && (!token || !args.zoneId.trim())) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Cloudflare zone ID and API token are required for auto-remediation.",
    );
  }
  const data = {
    dnsProvider: "CLOUDFLARE",
    zoneId: args.zoneId.trim() || null,
    apiTokenEncrypted: token ?? null,
    autoRemediation: args.autoRemediation,
    emailSpfInclude: args.emailSpfInclude?.trim() || null,
    emailDkimSelector: args.emailDkimSelector?.trim() || null,
    emailDkimValue: args.emailDkimValue === undefined
      ? existing?.emailDkimValue
      : args.emailDkimValue?.trim() || null,
    emailDmarcPolicy: args.emailDmarcPolicy,
    updatedById: args.actorUserId,
    lastError: null,
  };
  const row = await prisma.whiteLabelInfrastructureConfig.upsert({
    where: { partnerTenantId: partner.id },
    create: { partnerTenantId: partner.id, ...data },
    update: data,
  });
  return publicConfig(row);
}

async function cfRequest<T>(args: {
  token: string;
  zoneId: string;
  path: string;
  method?: string;
  body?: unknown;
}): Promise<T> {
  const response = await fetch(`${CF_BASE}/zones/${args.zoneId}${args.path}`, {
    method: args.method ?? "GET",
    headers: {
      Authorization: `Bearer ${args.token}`,
      "Content-Type": "application/json",
    },
    ...(args.body === undefined ? {} : { body: JSON.stringify(args.body) }),
  });
  const payload = (await response.json()) as CloudflareEnvelope<T>;
  if (!response.ok || payload.success === false || payload.result === undefined) {
    throw new Error(
      `Cloudflare ${args.method ?? "GET"} failed (${response.status}): ${payload.errors?.[0]?.message ?? "unknown error"}`,
    );
  }
  return payload.result;
}

function requireConnection(row: {
  apiTokenEncrypted: string | null;
  zoneId: string | null;
}) {
  const token = decryptTokenIfNeeded(row.apiTokenEncrypted);
  if (!token || !row.zoneId) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Cloudflare connection is incomplete. Save a zone ID and API token first.",
    );
  }
  return { token, zoneId: row.zoneId };
}

export async function testWhiteLabelInfrastructureConnection(partnerTenantId: string) {
  const row = await prisma.whiteLabelInfrastructureConfig.findUnique({
    where: { partnerTenantId },
  });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Infrastructure connection not found.");
  const connection = requireConnection(row);
  try {
    const zone = await cfRequest<{ id: string; name: string; status: string }>({
      ...connection,
      path: "",
    });
    await prisma.whiteLabelInfrastructureConfig.update({
      where: { id: row.id },
      data: { lastTestedAt: new Date(), lastError: null },
    });
    return { connected: true, zone: { id: zone.id, name: zone.name, status: zone.status } };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cloudflare connection failed.";
    await prisma.whiteLabelInfrastructureConfig.update({
      where: { id: row.id },
      data: { lastTestedAt: new Date(), lastError: message },
    });
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, message);
  }
}

async function listDnsRecords(
  connection: { token: string; zoneId: string },
  type: string,
  name: string,
) {
  return cfRequest<CloudflareDnsRecord[]>({
    ...connection,
    path: `/dns_records?type=${encodeURIComponent(type)}&name=${encodeURIComponent(name)}`,
  });
}

async function upsertDnsRecord(args: {
  connection: { token: string; zoneId: string };
  type: "CNAME" | "TXT";
  name: string;
  content: string;
}) {
  const records = await listDnsRecords(args.connection, args.type, args.name);
  const existing = records[0];
  const body = {
    type: args.type,
    name: args.name,
    content: args.content,
    ttl: 1,
    ...(args.type === "CNAME" ? { proxied: false } : {}),
  };
  if (existing) {
    await cfRequest<CloudflareDnsRecord>({
      ...args.connection,
      path: `/dns_records/${existing.id}`,
      method: "PUT",
      body,
    });
    return { action: "updated", type: args.type, name: args.name, content: args.content };
  }
  await cfRequest<CloudflareDnsRecord>({
    ...args.connection,
    path: "/dns_records",
    method: "POST",
    body,
  });
  return { action: "created", type: args.type, name: args.name, content: args.content };
}

function mergeSpf(existing: string | undefined, include: string): string {
  if (!existing) return `v=spf1 ${include} ~all`;
  if (existing.includes(include)) return existing;
  const terminal = existing.match(/\s[-~+?]all\s*$/i);
  return terminal
    ? `${existing.slice(0, terminal.index).trim()} ${include}${terminal[0]}`
    : `${existing.trim()} ${include} ~all`;
}

export async function remediateWhiteLabelDomain(args: {
  domainId: string;
  partnerTenantId: string;
}) {
  const [domain, config] = await Promise.all([
    prisma.domain.findFirst({
      where: {
        id: args.domainId,
        OR: [
          { tenantId: args.partnerTenantId },
          { partnerTenantId: args.partnerTenantId },
          { tenant: { parentTenantId: args.partnerTenantId } },
        ],
      },
      include: {
        tenant: {
          select: {
            id: true,
            emailFromAddress: true,
          },
        },
      },
    }),
    prisma.whiteLabelInfrastructureConfig.findUnique({
      where: { partnerTenantId: args.partnerTenantId },
    }),
  ]);
  if (!domain) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Manageable domain not found.");
  if (!config) throw new ApiError(ErrorCodes.CONFLICT, 409, "Infrastructure automation is not configured.");
  if (!config.autoRemediation) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Auto-remediation is disabled for this partner.");
  }
  const connection = requireConnection(config);
  const run = await prisma.whiteLabelRemediationRun.create({
    data: {
      configId: config.id,
      partnerTenantId: args.partnerTenantId,
      domainId: domain.id,
      action: "DNS_SSL_EMAIL_REMEDIATION",
    },
  });
  const steps: Array<Record<string, unknown>> = [];
  try {
    steps.push(
      await upsertDnsRecord({
        connection,
        type: "CNAME",
        name: domain.cnameHost,
        content: domain.cnameValue,
      }),
    );
    steps.push(
      await upsertDnsRecord({
        connection,
        type: "TXT",
        name: domain.txtHost,
        content: domain.txtValue,
      }),
    );

    const emailDomain = domain.tenant.emailFromAddress?.split("@")[1]?.toLowerCase();
    if (emailDomain && config.emailSpfInclude) {
      const records = await listDnsRecords(connection, "TXT", emailDomain);
      const currentSpf = records.find((record) => record.content.startsWith("v=spf1"));
      steps.push(
        await upsertDnsRecord({
          connection,
          type: "TXT",
          name: emailDomain,
          content: mergeSpf(currentSpf?.content, config.emailSpfInclude),
        }),
      );
    }
    if (emailDomain && config.emailDkimSelector && config.emailDkimValue) {
      const selector = config.emailDkimSelector.includes(".")
        ? config.emailDkimSelector
        : `${config.emailDkimSelector}._domainkey`;
      steps.push(
        await upsertDnsRecord({
          connection,
          type: "TXT",
          name: `${selector}.${emailDomain}`,
          content: config.emailDkimValue,
        }),
      );
    }
    if (emailDomain) {
      steps.push(
        await upsertDnsRecord({
          connection,
          type: "TXT",
          name: `_dmarc.${emailDomain}`,
          content: `v=DMARC1; p=${config.emailDmarcPolicy};`,
        }),
      );
    }

    // DNS propagation is asynchronous. These checks persist the authoritative
    // current state; a scheduled scan retries and promotes to LIVE later.
    const checked = await checkDomain(domain.id);
    const emailCheck = domain.tenant.emailFromAddress
      ? await verifyAndPersistEmailDomain(domain.tenant.id)
      : null;
    steps.push({
      action: "verified",
      domainStatus: checked.status,
      emailVerified: emailCheck?.verified ?? null,
    });
    const completed = await prisma.whiteLabelRemediationRun.update({
      where: { id: run.id },
      data: {
        status: WhiteLabelRemediationStatus.SUCCEEDED,
        steps: steps as Prisma.InputJsonValue,
        completedAt: new Date(),
      },
    });
    return completed;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Infrastructure remediation failed.";
    await prisma.whiteLabelRemediationRun.update({
      where: { id: run.id },
      data: {
        status: WhiteLabelRemediationStatus.FAILED,
        steps: steps as Prisma.InputJsonValue,
        error: message,
        completedAt: new Date(),
      },
    });
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, message);
  }
}

export async function listWhiteLabelRemediationRuns(partnerTenantId: string) {
  const rows = await prisma.whiteLabelRemediationRun.findMany({
    where: { partnerTenantId },
    include: { domain: { select: { domain: true } } },
    orderBy: { startedAt: "desc" },
    take: 100,
  });
  return rows.map((row) => ({
    ...row,
    domain: row.domain?.domain ?? null,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  }));
}

export const __test__ = { mergeSpf };
