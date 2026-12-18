// Image + video generation with OpenAI. New assets land in the approval queue and the Library.
// With a needId the prompt comes from the need (hidden zipper, velcro...) and the item gets a unique keyword:
// one live image and one live video per product + need, checked before any AI credits are spent.
import { Router } from "express";
import { z } from "zod";
import { toFile } from "openai";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { ah, HttpError } from "../lib/http.js";
import { openai } from "../lib/openai.js";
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
        kind: "IMAGE", storeId: b.storeId, productId: b.productId, prompt, model: env.imageModel, status: "GENERATING",
        title: b.title || need?.label || "", needId: need?.id ?? null, keyword,
      },
    })
    .catch(keywordTaken);
  try {
    const png = await makeImage(prompt, b.size, b.useProductImage ? product.imageUrl : null);
    const filePath = await saveFile("images", `${asset.id}.png`, png, "image/png");
    const saved = await db.asset.update({ where: { id: asset.id }, data: { status: "PENDING", filePath } });
    await addAssetToLibrary(saved, { mimeType: "image/png", size: png.length, data: png });
    res.status(201).json(saved);
  } catch (e) {
    await db.asset.delete({ where: { id: asset.id } }).catch(() => undefined);
    throw e;
  }
}));

/** Edits the product photo (keeps the real garment) when there is one, otherwise generates from text. */
async function makeImage(prompt: string, size: "1024x1024" | "1024x1536" | "1536x1024", productImageUrl: string | null) {
  const ai = openai();
  let b64: string | undefined;
  if (productImageUrl) {
    const img = await fetch(productImageUrl);
    if (!img.ok) throw new HttpError(502, "Could not download the product image");
    const file = await toFile(Buffer.from(await img.arrayBuffer()), "product.png", { type: img.headers.get("content-type") ?? "image/png" });
    b64 = (await ai.images.edit({ model: env.imageModel, image: file, prompt, size })).data?.[0]?.b64_json;
  } else {
    b64 = (await ai.images.generate({ model: env.imageModel, prompt, size })).data?.[0]?.b64_json;
  }
  if (!b64) throw new HttpError(502, "OpenAI returned no image");
  return Buffer.from(b64, "base64");
}

generate.post("/video", ah(async (req, res) => {
  const b = z
    .object({
      storeId: z.string(),
      productId: z.string(),
      seconds: z.enum(["4", "8", "12"]).default("8"),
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
        kind: "VIDEO", storeId: b.storeId, productId: b.productId, prompt, model: env.videoModel, status: "GENERATING",
        title: b.title || need?.label || "", needId: need?.id ?? null, keyword,
      },
    })
    .catch(keywordTaken);
  try {
    const job = await openai().videos.create({ model: env.videoModel, prompt, seconds: b.seconds, size: b.size });
    res.status(201).json(await db.asset.update({ where: { id: asset.id }, data: { openaiJobId: job.id } }));
  } catch (e) {
    await db.asset.delete({ where: { id: asset.id } });
    throw e;
  }
}));

/** Polls Sora; when finished, downloads the MP4 and moves the asset to PENDING. */
generate.post("/video/:id/refresh", ah(async (req, res) => {
  const asset = await db.asset.findUnique({ where: { id: String(req.params.id) } });
  if (!asset || asset.kind !== "VIDEO" || !asset.openaiJobId) throw new HttpError(404, "Video not found");
  if (asset.status !== "GENERATING") return res.json(asset);

  const job = await openai().videos.retrieve(asset.openaiJobId);
  if (job.status === "failed") {
    return res.json(await db.asset.update({ where: { id: asset.id }, data: { status: "FAILED", error: job.error?.message ?? "Generation failed" } }));
  }
  if (job.status !== "completed") return res.json({ ...asset, progress: job.progress ?? 0 });

  const content = await openai().videos.downloadContent(asset.openaiJobId);
  const mp4 = Buffer.from(await content.arrayBuffer());
  const filePath = await saveFile("videos", `${asset.id}.mp4`, mp4, "video/mp4");
  const saved = await db.asset.update({ where: { id: asset.id }, data: { status: "PENDING", filePath } });
  await addAssetToLibrary(saved, { mimeType: "video/mp4", size: mp4.length });
  res.json(saved);
}));
