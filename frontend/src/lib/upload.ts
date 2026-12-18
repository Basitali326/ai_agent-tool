// Content uploads (an image or video for a product, optionally for a need). Same path as the studios:
// straight to Vercel Blob in production, or posted to the API in local dev. The server checks and records it.
import { upload } from "@vercel/blob/client";
import { api } from "./api";
import type { Asset } from "./types";

export type UploadMode = { blob: boolean; maxVideoMb: number; maxImageMb: number };
export type AssetMeta = { storeId: string; productId: string; kind: "IMAGE" | "VIDEO"; title: string; needId?: string };

export const ACCEPT = { VIDEO: "video/mp4,video/webm,video/quicktime", IMAGE: "image/jpeg,image/png,image/webp" } as const;

export const uploadMode = () => api<UploadMode>("/uploads/mode");

export const maxMb = (mode: UploadMode, kind: AssetMeta["kind"]) => (kind === "VIDEO" ? mode.maxVideoMb : mode.maxImageMb);

export async function uploadAsset(file: File, meta: AssetMeta, mode: UploadMode, onProgress?: (pct: number) => void) {
  const limit = maxMb(mode, meta.kind);
  if (file.size > limit * 1048576) throw new Error(`${file.name} is larger than ${limit} MB`);
  const fields = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined && v !== "")) as Record<string, string>;
  if (mode.blob) {
    const blob = await upload(`${meta.kind === "VIDEO" ? "videos" : "images"}/${file.name}`, file, {
      access: "public",
      handleUploadUrl: "/api/uploads/blob",
      clientPayload: JSON.stringify(fields),
      multipart: file.size > 50 * 1048576,
      onUploadProgress: (p) => onProgress?.(Math.round(p.percentage)),
    });
    return api<Asset>("/uploads/register", { method: "POST", json: { ...fields, url: blob.url, fileName: file.name, mimeType: file.type, size: file.size } });
  }
  return api<Asset>(`/uploads/direct?${new URLSearchParams(fields)}`, {
    method: "POST",
    body: file,
    headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name) },
  });
}
