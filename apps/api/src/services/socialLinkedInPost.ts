import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { readMedia } from "../lib/mediaStorage";
import { assertTemplateMediaUpload } from "./templateMedia.service";

export interface LinkedInAsset { tenantId: string; fileName: string; kind: "image" | "video" }

/** Private references are bound to the authenticated workspace; no remote fetch. */
export function validateLinkedInPost(post: { tenantId: string; format: string; mediaUrls: string[]; title?: string | null; caption: string; locationId?: string | null }, requireMedia = false): LinkedInAsset | null {
  if (!["FEED", "VIDEO"].includes(post.format) || post.mediaUrls.length > 1 || post.locationId ||
      [...post.caption].length > 3000 || (post.title && [...post.title].length > 120)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a LinkedIn text/photo post or video, with up to 3,000 characters and one workspace upload.");
  }
  if (!post.mediaUrls.length) {
    if (post.format === "VIDEO" && requireMedia) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Upload a workspace MP4 before scheduling or publishing to LinkedIn.");
    return null;
  }
  const prefix = `nexaflow-social://${post.tenantId}/`;
  const fileName = post.mediaUrls[0].startsWith(prefix) ? post.mediaUrls[0].slice(prefix.length) : "";
  const ext = post.format === "VIDEO" ? "mp4" : "jpg";
  if (!new RegExp(`^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\\.${ext}$`, "i").test(fileName)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a media upload from this workspace for LinkedIn.");
  }
  return { tenantId: post.tenantId, fileName, kind: post.format === "VIDEO" ? "video" : "image" };
}

export async function loadLinkedInAsset(asset: LinkedInAsset) {
  const bytes = await readMedia({ ...asset, privateSocial: true, maxBytes: (asset.kind === "video" ? 16 : 5) * 1024 * 1024 });
  assertTemplateMediaUpload(asset.kind, asset.kind === "video" ? "video/mp4" : "image/jpeg", bytes);
  if (asset.kind === "video" && bytes.length < 75_000) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "LinkedIn videos must be at least 75 KB. Upload an MP4 up to 16 MB.");
  return { kind: asset.kind, bytes };
}
