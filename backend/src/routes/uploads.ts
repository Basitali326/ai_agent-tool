// Media library uploads (pre-made videos and images). Uploads land in the approval queue like generated media.
// Production (Vercel): the browser uploads straight to Vercel Blob with a short-lived token from /blob,
// because Vercel functions reject request bodies over 4.5 MB. Then /register records the asset.
// Local dev without a Blob token: the file is posted to /direct and saved in uploads/.
import express, { Router } from "express";
import { z } from "zod";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { saveFile } from "../lib/files.js";
import { addAssetToLibrary } from "../lib/library.js";
import { claimKeyword, keywordTaken } from "../lib/needs.js";
import { checkType, virusScan } from "../lib/ingest.js";
import { readStored, removeStored } from "../lib/storage.js";
import { takeQuota } from "../lib/quota.js";
import { contentChanged } from "../lib/jobs.js";
import { can } from "../lib/permissions.js";

export const uploads = Router();

// Max upload sizes, set with MAX_VIDEO_MB / MAX_IMAGE_MB (defaults 200 and 20).
const mb = (v: string | undefined, d: number) => Math.min(500, Math.max(1, Number(v) || d)) * 1024 * 1024;
const MAX_VIDEO = mb(process.env.MAX_VIDEO_MB, 200);
const MAX_IMAGE = mb(process.env.MAX_IMAGE_MB, 20);
const TYPES = {
  VIDEO: ["video/mp4", "video/webm", "video/quicktime"],
  IMAGE: ["image/jpeg", "image/png", "image/webp"],
} as const;
const EXT: Record<string, string> = {
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
};

const meta = z.object({
  storeId: z.string(),
  productId: z.string(),
  kind: z.enum(["IMAGE", "VIDEO"]),
  title: z.string().trim().max(80).default(""),
  needId: z.string().max(100).optional(),
});

async function checkProduct(storeId: string, productId: string) {
  const p = await db.product.findFirst({ where: { id: productId, storeId }, select: { id: true } });
  if (!p) throw new HttpError(404, "Product not found for this store; sync products first");
}

async function createAsset(m: z.infer<typeof meta>, filePath: string, fileName: string, userId: string | undefined) {
  const { keyword, need } = await claimKeyword(m.productId, m.needId, m.kind);
  await takeQuota(userId, "UPLOAD");
  const asset = await db.asset
    .create({
      data: {
        kind: m.kind, source: "UPLOAD", storeId: m.storeId, productId: m.productId,
        title: m.title || need?.label || "", prompt: m.title || fileName, model: "upload", status: "PENDING", filePath,
        needId: need?.id ?? null, keyword, createdById: userId ?? null,
      },
    })
    .catch(keywordTaken);
  contentChanged();
  return asset;
}

uploads.get("/mode", can("media.upload"), (_req, res) => {
  res.json({ blob: !!process.env.BLOB_READ_WRITE_TOKEN, maxVideoMb: MAX_VIDEO / 1048576, maxImageMb: MAX_IMAGE / 1048576 });
});

/** Issues a client upload token (called by @vercel/blob/client upload()). */
uploads.post("/blob", can("media.upload"), ah(async (req, res) => {
  const body = req.body as HandleUploadBody;
  const r = await handleUpload({
    body,
    request: req,
    onBeforeGenerateToken: async (_pathname, clientPayload) => {
      const m = meta.parse(JSON.parse(clientPayload ?? "{}"));
      await checkProduct(m.storeId, m.productId);
      await claimKeyword(m.productId, m.needId, m.kind); // fail early if this need can't take another one
      return {
        allowedContentTypes: [...TYPES[m.kind]],
        maximumSizeInBytes: m.kind === "VIDEO" ? MAX_VIDEO : MAX_IMAGE,
        addRandomSuffix: true,
      };
    },
  });
  res.json(r);
}));

/** Records a file the browser already uploaded to Vercel Blob. */
uploads.post("/register", can("media.upload"), ah(async (req, res) => {
  const b = meta
    .and(z.object({ url: z.string().url(), fileName: z.string().max(200).default(""), mimeType: z.string().max(120).optional(), size: z.number().int().min(0).optional() }))
    .parse(req.body);
  const host = new URL(b.url).hostname;
  if (!host.endsWith(".public.blob.vercel-storage.com")) throw new HttpError(400, "Unexpected upload URL");
  await checkProduct(b.storeId, b.productId);
  const mimeType = b.mimeType || (b.kind === "VIDEO" ? "video/mp4" : "image/jpeg");
  // Same checks as the Library: the bytes must match the type, and pass the virus scan.
  let data: Buffer;
  let scanStatus: "CLEAN" | "SKIPPED";
  try {
    if (!(TYPES[b.kind] as readonly string[]).includes(mimeType)) throw new HttpError(415, `Unsupported file type ${mimeType}`);
    data = await readStored(b.url);
    checkType(data, mimeType);
    scanStatus = await virusScan(data, b.url);
  } catch (e) {
    await removeStored(b.url).catch(() => undefined);
    throw e;
  }
  const asset = await createAsset(b, b.url, b.fileName, req.user?.id);
  await addAssetToLibrary(asset, { mimeType, size: data.length, name: b.title || b.fileName, data, scanStatus });
  res.status(201).json(asset);
}));

/** Local dev fallback: raw file body, metadata in the query string. */
uploads.post(
  "/direct",
  can("media.upload"), express.raw({ type: () => true, limit: MAX_VIDEO }),
  ah(async (req, res) => {
    const m = meta.parse(req.query);
    const type = String(req.get("content-type") ?? "").split(";")[0];
    if (!(TYPES[m.kind] as readonly string[]).includes(type)) throw new HttpError(415, `Unsupported file type ${type || "(none)"}`);
    const data = req.body as Buffer;
    if (!Buffer.isBuffer(data) || !data.length) throw new HttpError(400, "Empty file");
    if (m.kind === "IMAGE" && data.length > MAX_IMAGE) throw new HttpError(413, `Image is larger than ${MAX_IMAGE / 1048576} MB`);
    if (m.kind === "VIDEO" && data.length > MAX_VIDEO) throw new HttpError(413, `Video is larger than ${MAX_VIDEO / 1048576} MB`);
    checkType(data, type);
    const scanStatus = await virusScan(data);
    await checkProduct(m.storeId, m.productId);
    const asset = await createAsset(m, "", String(req.get("x-file-name") ?? ""), req.user?.id);
    const filePath = await saveFile(m.kind === "VIDEO" ? "videos" : "images", `${asset.id}.${EXT[type]}`, data, type);
    const saved = await db.asset.update({ where: { id: asset.id }, data: { filePath } });
    await addAssetToLibrary(saved, { mimeType: type, size: data.length, data, scanStatus, name: m.title || String(req.get("x-file-name") ? decodeURIComponent(String(req.get("x-file-name"))) : "") });
    res.status(201).json(saved);
  }),
);
