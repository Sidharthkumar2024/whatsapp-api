import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getApiUrl } from "../platformSettings.service";

type Part = Record<string, unknown>;
const MEDIA = ["IMAGE", "VIDEO", "DOCUMENT"];

/**
 * Meta does not reuse the sample picture it approved: every send of a template
 * with a media header must carry the file again. Broadcasts add it themselves;
 * this adds it for every other sender (API, chatbots, sequences, sheets, leads).
 */
export async function withTemplateMedia(
  tenantId: string | undefined, name: string, language: string, parts: Part[] = [],
): Promise<Part[]> {
  if (!tenantId || parts.some((part) => part.type === "header" || part.type === "carousel")) return parts;
  const rows = await prisma.whatsAppTemplate.findMany({
    where: { tenantId, name, language: { in: [...new Set([language, language.split("_")[0]])] } },
    select: { language: true, headerType: true, headerMediaUrl: true, carousel: true },
  });
  const template = rows.find((row) => row.language === language) ?? rows[0];
  if (!template) return parts;
  const cards = Array.isArray(template.carousel) ? template.carousel as Array<{ headerType?: string; headerMediaUrl?: string }> : [];
  const isMedia = (type?: string | null) => MEDIA.includes(type?.toUpperCase() ?? "");
  if (!isMedia(template.headerType) && !cards.some((card) => isMedia(card.headerType))) return parts;
  const apiUrl = await getApiUrl();
  const header = (type: string, link?: string | null): Part => {
    const kind = type.toLowerCase();
    let url: URL | null = null;
    try { url = new URL(link ?? "", link?.startsWith("/api/v1/media/file/") ? apiUrl : undefined); } catch { /* reported below */ }
    if (!url || url.protocol !== "https:" || url.username || url.password) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Template "${name}" has no usable ${kind} file. Sync templates or add the file again.`);
    }
    return { type: "header", parameters: [{ type: kind, [kind]: { link: url.href } }] };
  };
  if (cards.length) {
    return [...parts, { type: "carousel", cards: cards.map((card, index) => ({
      card_index: index, components: isMedia(card.headerType) ? [header(card.headerType!, card.headerMediaUrl)] : [],
    })) }];
  }
  return [header(template.headerType!, template.headerMediaUrl), ...parts];
}
