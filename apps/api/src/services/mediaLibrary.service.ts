// The workspace's uploaded marketing files: list them, see where each is
// used, and delete the ones nobody needs (ADR-147). Nothing is ever deleted
// automatically.
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { contentTypeForExt, extFromName, listStoredMedia, removeMedia, type StoredFile } from "../lib/mediaStorage";
import { removeRemoteUpload } from "./chatMediaStorage.service";

const SOURCES = {
  TemplateMedia: "Template", CampaignMedia: "Campaign", EmailMedia: "Email", FlowMedia: "Chatbot",
  SocialMedia: "Social post", AdCreativeMedia: "Ad", ProductMedia: "Product", ChatMedia: "Chat or campaign",
} as const;
export const DELETED_MEDIA = "MediaFile";
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface LibraryFile {
  id: string;
  name: string;
  /** Public address, or null when the file is only shown inside Social publishing. */
  url: string | null;
  kind: "image" | "video" | "audio" | "document";
  source: string;
  sizeBytes: number;
  createdAt: Date;
  usedIn: string[];
}
type Entry = LibraryFile & { file?: StoredFile; remoteUrl?: string; mimeType: string };

function kindOf(mimeType: string): LibraryFile["kind"] {
  const type = mimeType.split("/")[0];
  return type === "image" || type === "video" || type === "audio" ? type : "document";
}

function parse(value: string | null): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value ?? "null");
    return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

async function collect(tenantId: string) {
  const [created, deleted, stored, inbound] = await Promise.all([
    prisma.auditLog.findMany({
      where: { tenantId, action: "CREATE", resource: { in: Object.keys(SOURCES) }, resourceId: { not: null } },
      select: { resource: true, resourceId: true, newValues: true, createdAt: true },
      orderBy: { createdAt: "desc" }, take: 5000,
    }),
    prisma.auditLog.findMany({ where: { tenantId, action: "DELETE", resource: DELETED_MEDIA }, select: { resourceId: true } }),
    listStoredMedia(tenantId),
    prisma.message.findMany({
      where: { direction: "INBOUND", conversation: { tenantId }, mediaUrl: { contains: `/media/file/${tenantId}/` } },
      select: { mediaUrl: true },
    }),
  ]);
  const gone = new Set(deleted.map((row) => row.resourceId));
  const files = new Map(stored.map((file) => [file.id, file]));
  const entries = new Map<string, Entry>();
  for (const row of created) {
    const id = row.resourceId!;
    if (gone.has(id) || entries.has(id)) continue;
    const meta = parse(row.newValues);
    const file = files.get(id);
    const remoteUrl = typeof meta.url === "string" && meta.url.startsWith("https://") ? meta.url : undefined;
    if (!file && !remoteUrl) continue; // no longer on disk
    const source = SOURCES[row.resource as keyof typeof SOURCES];
    const mimeType = typeof meta.mimeType === "string" ? meta.mimeType : contentTypeForExt(extFromName(file?.fileName ?? remoteUrl ?? ""));
    entries.set(id, {
      id, source, mimeType, kind: kindOf(mimeType), file, remoteUrl, usedIn: [], createdAt: row.createdAt,
      name: typeof meta.fileName === "string" && meta.fileName ? meta.fileName : `${source} file`,
      url: file ? file.private ? null : `/api/v1/media/file/${tenantId}/${file.fileName}` : remoteUrl!,
      sizeBytes: file?.sizeBytes ?? (typeof meta.sizeBytes === "number" ? meta.sizeBytes : 0),
    });
  }
  // Files customers sent are part of the chat, so they are counted but not listed.
  const receivedNames = new Set(inbound.map((message) => message.mediaUrl!.split("/").at(-1)));
  const received = { files: 0, bytes: 0 };
  for (const file of stored) {
    if (entries.has(file.id)) continue;
    if (receivedNames.has(file.fileName)) {
      received.files += 1;
      received.bytes += file.sizeBytes;
      continue;
    }
    const mimeType = contentTypeForExt(extFromName(file.fileName));
    entries.set(file.id, {
      id: file.id, source: "Other", name: "Earlier upload", mimeType, kind: kindOf(mimeType), file, usedIn: [],
      url: file.private ? null : `/api/v1/media/file/${tenantId}/${file.fileName}`, sizeBytes: file.sizeBytes, createdAt: file.createdAt,
    });
  }
  return { entries: [...entries.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()), received };
}

// Rows in these tables stop needing a file once they are finished. Everything
// else that mentions a file counts as using it.
const STILL_NEEDED: Record<string, string> = {
  Campaign: `(r."status"::text IN ('DRAFT','SCHEDULED','RUNNING','PAUSED') OR r."nextRetryAt" IS NOT NULL)`,
  SocialPost: `r."status"::text <> 'PUBLISHED'`,
  EmailMarketingCampaign: `r."completedAt" IS NULL`,
  FlowRun: `r."completedAt" IS NULL`,
  ChatbotFlowVersion: `(EXISTS (SELECT 1 FROM "ChatbotFlow" f WHERE f."id" = r."flowId" AND f."runtimeVersion" = r."version")
    OR EXISTS (SELECT 1 FROM "FlowRun" x WHERE x."flowId" = r."flowId" AND x."flowVersion" = r."version" AND x."completedAt" IS NULL))`,
};
const HISTORY = new Set(["AuditLog", "ApiRequestLog", "UsageEvent", "Notification", "IncomingWebhookEvent", "LoginEvent"]);
const LABELS: Record<string, string> = {
  WhatsAppTemplate: "Template", Campaign: "Campaign", EmailCampaignTemplate: "Email template", EmailMarketingCampaign: "Email campaign",
  ChatbotFlow: "Chatbot", ChatbotFlowVersion: "Live chatbot", FlowRun: "Running chatbot", SocialPost: "Social post", CatalogProduct: "Product",
  Branding: "Branding", BrandKit: "Branding", Tenant: "Workspace settings", LandingPage: "Landing page", CannedReply: "Quick reply", Message: "Message waiting to send",
};
const NAMES: Record<string, string> = {
  WhatsAppTemplate: "name", Campaign: "name", EmailCampaignTemplate: "name", EmailMarketingCampaign: "subject",
  ChatbotFlow: "name", CatalogProduct: "title", LandingPage: "title",
};

// The table layout only changes with a release, so it is read once.
let layout: Promise<Array<{ table: string; columns: string[] }>> | null = null;
function textColumns() {
  layout ??= prisma.$queryRaw<Array<{ table: string; columns: string[] }>>`
    SELECT c.table_name AS "table", array_agg(c.column_name::text) AS "columns"
    FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
    WHERE c.table_schema = current_schema()
      AND (c.data_type IN ('text', 'json', 'jsonb') OR (c.data_type = 'ARRAY' AND c.udt_name = '_text'))
      AND (c.table_name = 'Tenant' OR EXISTS (SELECT 1 FROM information_schema.columns k
        WHERE k.table_schema = c.table_schema AND k.table_name = c.table_name AND k.column_name = 'tenantId'))
    GROUP BY c.table_name`.catch((error: unknown) => {
    layout = null;
    throw error;
  });
  return layout;
}

/**
 * Where a file is still needed. It looks through every table of the workspace
 * by the file's random id, so a feature added later is covered without a
 * change here.
 */
async function usesOf(tenantId: string, id: string): Promise<string[]> {
  const columns = await textColumns();
  const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
  const parts = columns.filter(({ table }) => !HISTORY.has(table)).map(({ table, columns: names }) => {
    const name = NAMES[table] ? `r.${quote(NAMES[table])}` : "NULL";
    const match = names.map((column) => `r.${quote(column)}::text LIKE $2`).join(" OR ");
    return `(SELECT '${table.replace(/'/g, "''")}' AS "table", ${name}::text AS "name" FROM ${quote(table)} r
      WHERE r.${table === "Tenant" ? '"id"' : '"tenantId"'} = $1 AND (${match})${STILL_NEEDED[table] ? ` AND ${STILL_NEEDED[table]}` : ""} LIMIT 5)`;
  });
  parts.push(`(SELECT 'Message' AS "table", NULL::text AS "name" FROM "Message" r JOIN "Conversation" c ON c."id" = r."conversationId"
    WHERE c."tenantId" = $1 AND r."status"::text = 'PENDING' AND r."direction"::text = 'OUTBOUND' AND r."createdAt" > now() - interval '7 days'
      AND (r."mediaUrl" LIKE $2 OR r."content" LIKE $2 OR r."nativePayload"::text LIKE $2) LIMIT 1)`);
  const rows = await prisma.$queryRawUnsafe<Array<{ table: string; name: string | null }>>(parts.join(" UNION ALL "), tenantId, `%${id}%`);
  return [...new Set(rows.map(({ table, name }) => `${LABELS[table] ?? "Another part of your workspace"}${name ? `: ${name}` : ""}`))];
}

function publicFile({ file: _file, remoteUrl: _remoteUrl, mimeType: _mimeType, ...entry }: Entry): LibraryFile {
  return entry;
}

export async function listMediaLibrary(tenantId: string, input: { page: number; limit: number; kind?: string; search?: string }) {
  const { entries, received } = await collect(tenantId);
  const search = input.search?.toLowerCase();
  const matching = entries.filter((entry) => (!input.kind || entry.kind === input.kind) &&
    (!search || entry.name.toLowerCase().includes(search) || entry.source.toLowerCase().includes(search)));
  const rows = matching.slice((input.page - 1) * input.limit, input.page * input.limit);
  // One lookup at a time keeps the database free for live chats.
  for (const row of rows) row.usedIn = await usesOf(tenantId, row.id);
  return {
    total: matching.length,
    files: rows.map(publicFile),
    summary: { files: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.sizeBytes, 0), received },
  };
}

export async function deleteMediaFile(tenantId: string, id: string) {
  const entry = UUID.test(id) ? (await collect(tenantId)).entries.find((item) => item.id === id) : undefined;
  if (!entry) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This file was not found or is already deleted.");
  const uses = await usesOf(tenantId, id);
  if (uses.length) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `This file is still in use (${uses.slice(0, 3).join(", ")}). Replace it there first.`);
  }
  if (entry.file) await removeMedia(tenantId, entry.file);
  else await removeRemoteUpload(tenantId, entry.remoteUrl!, entry.mimeType);
  return { id, name: entry.name, source: entry.source, sizeBytes: entry.sizeBytes };
}

export async function deletedMediaIds(tenantId: string, ids: string[]) {
  const where: Prisma.AuditLogWhereInput = { tenantId, action: "DELETE", resource: DELETED_MEDIA, resourceId: { in: ids } };
  return new Set((await prisma.auditLog.findMany({ where, select: { resourceId: true } })).map((row) => row.resourceId));
}
