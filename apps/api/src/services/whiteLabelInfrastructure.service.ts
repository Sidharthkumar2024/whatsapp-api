import {
  prisma,
  Prisma,
  TenantType,
  WhiteLabelRemediationStatus,
} from "@nexaflow/db";
import { ApiError, DomainPortalType, DomainStatus, ErrorCodes } from "@nexaflow/shared";
import { decryptTokenIfNeeded, encryptToken } from "../lib/tokenCrypto";
import { buildDomainRecords, checkDomain, normalizeDomain } from "./domain.service";
import { verifyAndPersistEmailDomain } from "./emailDomain.service";
import { logAudit } from "./audit.service";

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
  proxied?: boolean;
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
  signal?: AbortSignal;
}): Promise<T> {
  const response = await fetch(`${CF_BASE}/zones/${encodeURIComponent(args.zoneId)}${args.path}`, {
    method: args.method ?? "GET",
    headers: {
      Authorization: `Bearer ${args.token}`,
      "Content-Type": "application/json",
    },
    ...(args.body === undefined ? {} : { body: JSON.stringify(args.body) }),
    ...(args.signal ? { signal: args.signal, redirect: "error" as const } : {}),
  });
  const payload = (await response.json()) as CloudflareEnvelope<T>;
  if (!response.ok || payload.success === false || payload.result === undefined) {
    throw new Error(
      `Cloudflare ${args.method ?? "GET"} failed (${response.status}): ${payload.errors?.[0]?.message ?? "unknown error"}`,
    );
  }
  return payload.result;
}

export type WhiteLabelSetupDnsResult =
  | { status: "configured"; recordsCreated: number }
  | { status: "skipped" | "conflict"; reason: string };

type SetupRecord = { type: "CNAME" | "TXT"; name: string; content: string };
const zoneIdPattern = /^[a-f0-9]{32}$/i;
const dnsName = (name: string) => name.trim().toLowerCase().replace(/\.$/, "");
const txtContent = (content: string) => content.trim().replace(/^"(.*)"$/, "$1");

function setupRecordState(expected: SetupRecord, records: CloudflareDnsRecord[]): "present" | "missing" | "conflict" {
  // A full page may hide other records. Leave heavily populated names to manual setup.
  if (records.length >= 1000) return "conflict";
  const atName = records.filter((record) => dnsName(record.name) === dnsName(expected.name));
  if (expected.type === "CNAME") {
    if (atName.length === 0) return "missing";
    return atName.length === 1 && atName[0].type === "CNAME" && !atName[0].proxied && dnsName(atName[0].content) === dnsName(expected.content)
      ? "present" : "conflict";
  }
  if (atName.some(({ type }) => type === "CNAME" || type === "NS")) return "conflict";
  const txt = atName.filter(({ type }) => type === "TXT").map(({ content }) => txtContent(content));
  if (txt.some((value) => value.startsWith("nexaflow-verify=") && value !== expected.content)) return "conflict";
  return txt.includes(expected.content) ? "present" : "missing";
}

/** Called by the owner-authorized portal setup route. Adds only missing portal DNS records. */
export async function applyWhiteLabelSetupDns(args: {
  partnerTenantId: string;
  domainId: string;
  actorUserId: string;
}): Promise<WhiteLabelSetupDnsResult> {
  const [domain, config] = await Promise.all([
    prisma.domain.findFirst({
      where: {
        id: args.domainId, tenantId: args.partnerTenantId, portalType: DomainPortalType.CUSTOMER,
        tenant: { type: TenantType.WHITE_LABEL, status: "ACTIVE" },
      },
      select: { domain: true, status: true, verificationToken: true, cnameHost: true, cnameValue: true, txtHost: true, txtValue: true },
    }),
    prisma.whiteLabelInfrastructureConfig.findUnique({ where: { partnerTenantId: args.partnerTenantId } }),
  ]);
  if (!domain) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer portal domain not found.");
  if (domain.status === DomainStatus.SUSPENDED) return { status: "conflict", reason: "Reactivate the domain before applying DNS records." };
  if (!config?.autoRemediation) return { status: "skipped", reason: "Cloudflare DNS automation is not enabled." };
  if (config.dnsProvider !== "CLOUDFLARE" || !config.apiTokenEncrypted || !config.zoneId || !zoneIdPattern.test(config.zoneId)) {
    return { status: "skipped", reason: "Save a Cloudflare zone ID and DNS token to apply DNS automatically." };
  }

  let recordsCreated = 0;
  const finish = async (result: WhiteLabelSetupDnsResult) => {
    await logAudit({
      tenantId: args.partnerTenantId, userId: args.actorUserId, action: "UPDATE", resource: "WhiteLabelSetupDns", resourceId: args.domainId,
      newValues: { ...result, recordsCreated },
    });
    return result;
  };
  const instructions = buildDomainRecords(domain.domain, DomainPortalType.CUSTOMER, domain.verificationToken);
  let validHostname = false;
  try { validHostname = normalizeDomain(domain.domain) === domain.domain; } catch { /* Invalid stored hostname. */ }
  if (!validHostname || !/^[A-Za-z0-9_-]{24}$/.test(domain.verificationToken) ||
      domain.cnameHost !== instructions.cnameHost || domain.cnameValue !== instructions.cnameValue ||
      domain.txtHost !== instructions.txtHost || domain.txtValue !== instructions.txtValue || domain.txtHost.length > 253) {
    return finish({ status: "conflict", reason: "The saved portal DNS instructions could not be verified." });
  }
  const expected: SetupRecord[] = [
    { type: "TXT", name: instructions.txtHost, content: instructions.txtValue },
    { type: "CNAME", name: instructions.cnameHost, content: instructions.cnameValue },
  ];

  try {
    const connection = { ...requireConnection(config), signal: AbortSignal.timeout(15000) };
    const zone = await cfRequest<{ id: string; name: string; status: string; type?: string }>({ ...connection, path: "" });
    if (zone.id !== config.zoneId || zone.status !== "active" || (zone.type && zone.type !== "full") || !dnsName(zone.name) ||
        !expected.every(({ name }) => dnsName(name).endsWith(`.${dnsName(zone.name)}`))) {
      return finish({ status: "conflict", reason: "The customer portal must be a subdomain of the connected active Cloudflare zone." });
    }

    const recordsPath = (name: string) => `/dns_records?name.exact=${encodeURIComponent(name)}&per_page=1000`;
    const readRecords = (name: string) => cfRequest<CloudflareDnsRecord[]>({ ...connection, path: recordsPath(name) });
    const zoneLabels = dnsName(zone.name).split(".").length;
    const hostLabels = dnsName(instructions.cnameHost).split(".");
    const ancestorNames = hostLabels.slice(1, hostLabels.length - zoneLabels).map((_, index) => hostLabels.slice(index + 1).join("."));
    // A customer can delegate part of an otherwise matching Cloudflare zone.
    // Records in the parent zone would not be served for that delegated host.
    const delegated = Promise.all(ancestorNames.map((name) => cfRequest<CloudflareDnsRecord[]>({ ...connection, path: `${recordsPath(name)}&type=NS` })));
    const [states, delegationRecords] = await Promise.all([
      Promise.all(expected.map(async (record) => setupRecordState(record, await readRecords(record.name)))),
      delegated,
    ]);
    if (delegationRecords.some((records) => records.some(({ type }) => type === "NS"))) {
      return finish({ status: "conflict", reason: "Connect the Cloudflare zone that serves this delegated customer portal subdomain." });
    }
    const conflict = states.indexOf("conflict");
    if (conflict !== -1) return finish({ status: "conflict", reason: `Review the existing DNS records for ${expected[conflict].name}.` });

    for (const [index, record] of expected.entries()) {
      if (states[index] !== "missing") continue;
      try {
        await cfRequest<CloudflareDnsRecord>({
          ...connection, path: "/dns_records", method: "POST",
          body: { ...record, ttl: 1, ...(record.type === "CNAME" ? { proxied: false } : { content: `"${record.content}"` }) },
        });
        recordsCreated += 1;
      } catch (error) {
        // Another click can create the same record after the initial reads.
        if (setupRecordState(record, await readRecords(record.name)) !== "present") throw error;
      }
    }
    return finish({ status: "configured", recordsCreated });
  } catch {
    return finish({ status: "conflict", reason: "Cloudflare could not apply the DNS records. Review the instructions or try again." });
  }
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
  const records = await cfRequest<CloudflareDnsRecord[]>({
    ...connection,
    path: `/dns_records?type=${encodeURIComponent(type)}&name.exact=${encodeURIComponent(name)}&per_page=1000`,
  });
  if (records.length >= 1000) throw new Error(`Too many DNS records at ${name} to repair automatically.`);
  return records.filter((record) => record.type === type && dnsName(record.name) === dnsName(name));
}

async function upsertDnsRecord(args: {
  connection: { token: string; zoneId: string };
  type: "CNAME" | "TXT";
  name: string;
  content: string | ((previous?: string) => string);
  txtMatch?: RegExp;
}) {
  const records = await listDnsRecords(args.connection, args.type, args.name);
  const { txtMatch } = args;
  const matching = txtMatch
    ? records.filter((record) => txtMatch.test(txtContent(record.content)))
    : records;
  if (matching.length > 1) throw new Error(`Resolve the duplicate ${args.type} records at ${args.name} and retry.`);
  const existing = matching[0];
  const current = existing && (args.type === "CNAME" ? dnsName(existing.content) : txtContent(existing.content));
  const content = typeof args.content === "function" ? args.content(current) : args.content;
  const normalized = args.type === "CNAME" ? dnsName(content) : content;
  if (existing && current === normalized && (args.type === "TXT" || !existing.proxied)) {
    return { action: "unchanged", type: args.type, name: args.name };
  }
  const body = {
    type: args.type,
    name: args.name,
    content: args.type === "TXT" ? JSON.stringify(content) : content,
    ...(args.type === "CNAME" ? { proxied: false } : {}),
  };
  if (existing) {
    await cfRequest<CloudflareDnsRecord>({
      ...args.connection,
      path: `/dns_records/${encodeURIComponent(existing.id)}`,
      method: "PATCH",
      body,
    });
    return { action: "updated", type: args.type, name: args.name };
  }
  await cfRequest<CloudflareDnsRecord>({
    ...args.connection,
    path: "/dns_records",
    method: "POST",
    body: { ...body, ttl: 1 },
  });
  return { action: "created", type: args.type, name: args.name };
}

function mergeSpf(existing: string | undefined, include: string): string {
  if (!existing) return `v=spf1 ${include} ~all`;
  if (existing.includes(include)) return existing;
  const terminal = existing.match(/\s[-~+?]all\s*$/i);
  return terminal
    ? `${existing.slice(0, terminal.index).trim()} ${include}${terminal[0]}`
    : `${existing.trim()} ${include} ~all`;
}

function mergeDmarcPolicy(existing: string | undefined, policy: string): string {
  if (!existing) return `v=DMARC1; p=${policy};`;
  if (/;\s*p\s*=/i.test(existing)) return existing.replace(/(;\s*p\s*=\s*)[^;]*/i, `$1${policy}`);
  return `${existing.replace(/;\s*$/, "")}; p=${policy};`;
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
  if (domain.status === DomainStatus.SUSPENDED) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Reactivate the domain before repairing its DNS records.");
  }
  if (!config) throw new ApiError(ErrorCodes.CONFLICT, 409, "Infrastructure automation is not configured.");
  if (!config.autoRemediation) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Auto-remediation is disabled for this partner.");
  }
  const connection = { ...requireConnection(config), signal: AbortSignal.timeout(15_000) };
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
        txtMatch: /^nexaflow-verify=/i,
      }),
    );

    const emailDomain = domain.tenant.emailFromAddress?.split("@")[1]?.toLowerCase();
    if (emailDomain && config.emailSpfInclude) {
      const spfInclude = config.emailSpfInclude;
      steps.push(
        await upsertDnsRecord({
          connection,
          type: "TXT",
          name: emailDomain,
          content: (current) => mergeSpf(current, spfInclude),
          txtMatch: /^v=spf1(?:\s|$)/i,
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
          txtMatch: /^(?:v=dkim1(?:\s*;|$)|(?:[^;]*;)*\s*p=)/i,
        }),
      );
    }
    if (emailDomain) {
      steps.push(
        await upsertDnsRecord({
          connection,
          type: "TXT",
          name: `_dmarc.${emailDomain}`,
          content: (current) => mergeDmarcPolicy(current, config.emailDmarcPolicy),
          txtMatch: /^v=dmarc1(?:\s*;|$)/i,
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
