// Image + video generation (Gemini or OpenAI, see lib/mediaAi.ts). New assets land in the approval queue and the Library.
// With a needId the prompt comes from the need (hidden zipper, velcro...) and the item gets a unique keyword:
// one live image and one live video per product + need, checked before any AI credits are spent.
import { Router } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { generateImage, imageModelName, startVideo, videoModelName, videoStatus } from "../lib/mediaAi.js";
import { saveFile } from "../lib/files.js";
import { addAssetToLibrary } from "../lib/library.js";
import { claimKeyword, keywordTaken, needPrompt } from "../lib/needs.js";

export const generate = Router();

async function productFor(storeId: string, productId: string) {
  const p = await db.product.findFirst({ where: { id: productId, storeId } });
  if (!p) throw new HttpError(404, "Product not found for this store; sync products first");
  return p;
}

/** A free prompt, or a need (its prompt is built for the product) plus optional extra notes. */
const promptFields = z
  .object({ prompt: z.string().trim().max(4000).default(""), needId: z.string().max(100).optional(), title: z.string().trim().max(80).default("") })
  .refine((b) => b.needId || b.prompt.length >= 3, { message: "Write a prompt or pick a need", path: ["prompt"] });

generate.post("/image", ah(async (req, res) => {
  const b = z
    .object({
      storeId: z.string(),
      productId: z.string(),
      useProductImage: z.boolean().default(true),
      size: z.enum(["1024x1024", "1024x1536", "1536x1024"]).default("1024x1024"),
    })
    .and(promptFields)
    .parse(req.body);
  const product = await productFor(b.storeId, b.productId);
  const { keyword, need } = await claimKeyword(product.id, b.needId, "IMAGE");
  const prompt = need ? needPrompt(need, product.title, b.prompt, "IMAGE") : b.prompt;
  // Reserve the item (and its keyword) before paying for the image; a failed call removes it again.
  const asset = await db.asset
    .create({
      data: {
        kind: "IMAGE", storeId: b.storeId, productId: b.productId, prompt, model: imageModelName(), status: "GENERATING",
        title: b.title || need?.label || "", needId: need?.id ?? null, keyword,
      },
    })
    .catch(keywordTaken);
  try {
    const png = await generateImage(prompt, b.size, b.useProductImage ? product.imageUrl : null);
    const filePath = await saveFile("images", `${asset.id}.png`, png, "image/png");
    const saved = await db.asset.update({ where: { id: asset.id }, data: { status: "PENDING", filePath } });
    await addAssetToLibrary(saved, { mimeType: "image/png", size: png.length, data: png });
    res.status(201).json(saved);
  } catch (e) {
    await db.asset.delete({ where: { id: asset.id } }).catch(() => undefined);
    throw e;
  }
}));

generate.post("/video", ah(async (req, res) => {
  const b = z
    .object({
      storeId: z.string(),
      productId: z.string(),
      seconds: z.enum(["4", "8", "12"]).default("8"),
      useProductImage: z.boolean().default(true),
      size: z.enum(["720x1280", "1280x720"]).default("720x1280"),
    })
    .and(promptFields)
    .parse(req.body);
  const product = await productFor(b.storeId, b.productId);
  const { keyword, need } = await claimKeyword(product.id, b.needId, "VIDEO");
  const prompt = need ? needPrompt(need, product.title, b.prompt, "VIDEO") : b.prompt;
  // Reserve the keyword before paying for the video, then attach the job.
  const asset = await db.asset
    .create({
      data: {
        kind: "VIDEO", storeId: b.storeId, productId: b.productId, prompt, model: videoModelName(), status: "GENERATING",
        title: b.title || need?.label || "", needId: need?.id ?? null, keyword,
      },
    })
    .catch(keywordTaken);
  try {
    const jobId = await startVideo({ prompt, seconds: Number(b.seconds), shape: b.size, productImageUrl: b.useProductImage ? product.imageUrl : null });
    res.status(201).json(await db.asset.update({ where: { id: asset.id }, data: { openaiJobId: jobId } }));
  } catch (e) {
    await db.asset.delete({ where: { id: asset.id } });
    throw e;
  }
}));

/** Polls the video job (Gemini or Sora); when finished, downloads the MP4 and moves the asset to PENDING. */
generate.post("/video/:id/refresh", ah(async (req, res) => {
  const asset = await db.asset.findUnique({ where: { id: String(req.params.id) } });
  if (!asset || asset.kind !== "VIDEO" || !asset.openaiJobId) throw new HttpError(404, "Video not found");
  if (asset.status !== "GENERATING") return res.json(asset);

  const st = await videoStatus(asset.openaiJobId);
  if (st.state === "failed") return res.json(await db.asset.update({ where: { id: asset.id }, data: { status: "FAILED", error: st.error } }));
  if (st.state === "running") return res.json({ ...asset, progress: st.progress ?? 0 });

  const mp4 = st.mp4;
  const filePath = await saveFile("videos", `${asset.id}.mp4`, mp4, "video/mp4");
  const saved = await db.asset.update({ where: { id: asset.id }, data: { status: "PENDING", filePath } });
  await addAssetToLibrary(saved, { mimeType: "video/mp4", size: mp4.length });
  res.json(saved);
}));
