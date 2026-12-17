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

export const uploads = Router();

const MAX_VIDEO = 200 * 1024 * 1024;
const MAX_IMAGE = 20 * 1024 * 1024;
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
});

async function checkProduct(storeId: string, productId: string) {
  const p = await db.product.findFirst({ where: { id: productId, storeId }, select: { id: true } });
  if (!p) throw new HttpError(404, "Product not found for this store; sync products first");
}

const createAsset = (m: z.infer<typeof meta>, filePath: string, fileName: string) =>
  db.asset.create({
    data: {
      kind: m.kind, source: "UPLOAD", storeId: m.storeId, productId: m.productId,
      title: m.title, prompt: m.title || fileName, model: "upload", status: "PENDING", filePath,
    },
  });

uploads.get("/mode", (_req, res) => {
  res.json({ blob: !!process.env.BLOB_READ_WRITE_TOKEN, maxVideoMb: MAX_VIDEO / 1048576, maxImageMb: MAX_IMAGE / 1048576 });
});

/** Issues a client upload token (called by @vercel/blob/client upload()). */
uploads.post("/blob", ah(async (req, res) => {
  const body = req.body as HandleUploadBody;
  const r = await handleUpload({
    body,
    request: req,
    onBeforeGenerateToken: async (_pathname, clientPayload) => {
      const m = meta.parse(JSON.parse(clientPayload ?? "{}"));
      await checkProduct(m.storeId, m.productId);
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
uploads.post("/register", ah(async (req, res) => {
  const b = meta
    .and(z.object({ url: z.string().url(), fileName: z.string().max(200).default(""), mimeType: z.string().max(120).optional(), size: z.number().int().min(0).optional() }))
    .parse(req.body);
  const host = new URL(b.url).hostname;
  if (!host.endsWith(".public.blob.vercel-storage.com")) throw new HttpError(400, "Unexpected upload URL");
  await checkProduct(b.storeId, b.productId);
  const asset = await createAsset(b, b.url, b.fileName);
  const mimeType = b.mimeType || (b.kind === "VIDEO" ? "video/mp4" : "image/jpeg");
  await addAssetToLibrary(asset, { mimeType, size: b.size ?? 0, name: b.title || b.fileName });
  res.status(201).json(asset);
}));

/** Local dev fallback: raw file body, metadata in the query string. */
uploads.post(
  "/direct",
  express.raw({ type: () => true, limit: MAX_VIDEO }),
  ah(async (req, res) => {
    const m = meta.parse(req.query);
    const type = String(req.get("content-type") ?? "").split(";")[0];
    if (!(TYPES[m.kind] as readonly string[]).includes(type)) throw new HttpError(415, `Unsupported file type ${type || "(none)"}`);
    const data = req.body as Buffer;
    if (!Buffer.isBuffer(data) || !data.length) throw new HttpError(400, "Empty file");
    if (m.kind === "IMAGE" && data.length > MAX_IMAGE) throw new HttpError(413, "Image is too large");
    await checkProduct(m.storeId, m.productId);
    const asset = await createAsset(m, "", String(req.get("x-file-name") ?? ""));
    const filePath = await saveFile(m.kind === "VIDEO" ? "videos" : "images", `${asset.id}.${EXT[type]}`, data, type);
    const saved = await db.asset.update({ where: { id: asset.id }, data: { filePath } });
    await addAssetToLibrary(saved, { mimeType: type, size: data.length, name: m.title || String(req.get("x-file-name") ? decodeURIComponent(String(req.get("x-file-name"))) : "") });
    res.status(201).json(saved);
  }),
);
