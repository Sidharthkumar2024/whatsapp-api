import { z } from "zod";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { readMedia } from "../lib/mediaStorage";
import { assertTemplateMediaUpload } from "./templateMedia.service";

export const youtubeOptionsSchema = z.object({
  categoryId: z.string().regex(/^[1-9][0-9]?$/),
  privacyStatus: z.enum(["public", "private", "unlisted"]),
  madeForKids: z.boolean(),
}).strict();

function youtubeVideoAsset(tenantId: string, value: string) {
  const prefix = `nexaflow-youtube://${tenantId}/`;
  const filename = value.startsWith(prefix) ? value.slice(prefix.length) : "";
  if (!/^[a-f0-9-]{36}\.mp4$/i.test(filename)) return null;
  return { tenantId, fileName: filename };
}

export function validateYouTubePost(post: { tenantId: string; title: string | null; caption: string; mediaUrls: string[]; youtubeOptions: unknown }) {
  if (!post.title?.trim() || [...post.title.trim()].length > 100 || /[<>]/.test(post.title) ||
      Buffer.byteLength(post.caption, "utf8") > 5000 || /[<>]/.test(post.caption)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter a YouTube title up to 100 characters and a description up to 5,000 bytes, without angle brackets.");
  }
  const options = youtubeOptionsSchema.parse(post.youtubeOptions);
  const asset = post.mediaUrls.length === 1 ? youtubeVideoAsset(post.tenantId, post.mediaUrls[0]) : null;
  if (!asset) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Upload an MP4 from this workspace before publishing to YouTube.");
  return { title: post.title, options, asset };
}

export async function loadYouTubeVideo(asset: { tenantId: string; fileName: string }) {
  const bytes = await readMedia({ ...asset, maxBytes: 16 * 1024 * 1024, privateVideo: true });
  assertTemplateMediaUpload("video", "video/mp4", bytes);
  return bytes;
}
