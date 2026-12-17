// Image + video generation with OpenAI. New assets land in the approval queue.
import { Router } from "express";
import { z } from "zod";
import { toFile } from "openai";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { ah, HttpError } from "../lib/http.js";
import { openai } from "../lib/openai.js";
import { saveFile } from "../lib/files.js";
import { addAssetToLibrary } from "../lib/library.js";

export const generate = Router();

async function productFor(storeId: string, productId: string) {
  const p = await db.product.findFirst({ where: { id: productId, storeId } });
  if (!p) throw new HttpError(404, "Product not found for this store; sync products first");
  return p;
}

generate.post("/image", ah(async (req, res) => {
  const b = z
    .object({
      storeId: z.string(),
      productId: z.string(),
      prompt: z.string().trim().min(3).max(4000),
      useProductImage: z.boolean().default(true),
      size: z.enum(["1024x1024", "1024x1536", "1536x1024"]).default("1024x1024"),
    })
    .parse(req.body);
  const product = await productFor(b.storeId, b.productId);
  const ai = openai();

  let b64: string | undefined;
  if (b.useProductImage && product.imageUrl) {
    const img = await fetch(product.imageUrl);
    if (!img.ok) throw new HttpError(502, "Could not download the product image");
    const file = await toFile(Buffer.from(await img.arrayBuffer()), "product.png", { type: img.headers.get("content-type") ?? "image/png" });
    const r = await ai.images.edit({ model: env.imageModel, image: file, prompt: b.prompt, size: b.size });
    b64 = r.data?.[0]?.b64_json;
  } else {
    const r = await ai.images.generate({ model: env.imageModel, prompt: b.prompt, size: b.size });
    b64 = r.data?.[0]?.b64_json;
  }
  if (!b64) throw new HttpError(502, "OpenAI returned no image");

  const asset = await db.asset.create({
    data: { kind: "IMAGE", storeId: b.storeId, productId: b.productId, prompt: b.prompt, model: env.imageModel, status: "PENDING" },
  });
  const png = Buffer.from(b64, "base64");
  const filePath = await saveFile("images", `${asset.id}.png`, png, "image/png");
  const saved = await db.asset.update({ where: { id: asset.id }, data: { filePath } });
  await addAssetToLibrary(saved, { mimeType: "image/png", size: png.length });
  res.status(201).json(saved);
}));

generate.post("/video", ah(async (req, res) => {
  const b = z
    .object({
      storeId: z.string(),
      productId: z.string(),
      prompt: z.string().trim().min(3).max(4000),
      seconds: z.enum(["4", "8", "12"]).default("8"),
      size: z.enum(["720x1280", "1280x720"]).default("720x1280"),
    })
    .parse(req.body);
  await productFor(b.storeId, b.productId);
  const job = await openai().videos.create({ model: env.videoModel, prompt: b.prompt, seconds: b.seconds, size: b.size });
  const asset = await db.asset.create({
    data: {
      kind: "VIDEO", storeId: b.storeId, productId: b.productId, prompt: b.prompt,
      model: env.videoModel, status: "GENERATING", openaiJobId: job.id,
    },
  });
  res.status(201).json(asset);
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
