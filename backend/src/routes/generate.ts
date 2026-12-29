// Image + video generation (Gemini or OpenAI, see lib/mediaAi.ts). A request only checks the
// rules and queues the item (lib/jobs.ts): it answers at once with status QUEUED, and the portal
// polls /status until the item is PENDING (waiting for approval) or FAILED.
// With a needId the prompt is built from the need and the item gets its own unique keyword.
// Each item of a product + need + kind is one version (v1, v2…): a new version can start from
// the product photo or edit an existing image version (baseAssetId), with a prompt written in full.
import { Router, type Request } from "express";
import { z } from "zod";
import { db } from "../lib/db.js";
import { ah, HttpError } from "../lib/http.js";
import { imageModelName, requireVideoGeneration, videoGenerationOn, videoModelName } from "../lib/mediaAi.js";
import { claimKeyword, keywordTaken, needPrompt } from "../lib/needs.js";
import { advance, enqueue, type JobInput } from "../lib/jobs.js";
import { giveBackQuota, quotaToday, takeQuota } from "../lib/quota.js";
import { can } from "../lib/permissions.js";

export const generate = Router();

async function productFor(storeId: string, productId: string) {
  const p = await db.product.findFirst({ where: { id: productId, storeId } });
  if (!p) throw new HttpError(404, "Product not found for this store; sync products first");
  return p;
}

/**
 * A free prompt, or a need (its prompt is built for the product) plus optional extra notes.
 * `exactPrompt` is used word for word (the edit screen's prompt); `baseAssetId` is an image to edit.
 */
const promptFields = z
  .object({
    prompt: z.string().trim().max(4000).default(""),
    exactPrompt: z.string().trim().min(3).max(4000).optional(),
    needId: z.string().max(100).optional(),
    baseAssetId: z.string().max(40).optional(),
    title: z.string().trim().max(80).default(""),
  })
  .refine((b) => b.needId || b.exactPrompt || b.prompt.length >= 3, { message: "Write a prompt or pick a need", path: ["prompt"] });

/** The image a new version edits: it must be an image of the same product with a file. */
async function checkBase(baseAssetId: string | undefined, productId: string) {
  if (!baseAssetId) return undefined;
  const base = await db.asset.findUnique({ where: { id: baseAssetId }, select: { productId: true, kind: true, filePath: true } });
  if (!base || base.productId !== productId) throw new HttpError(404, "The version to edit was not found for this product");
  if (base.kind !== "IMAGE" || !base.filePath) throw new HttpError(400, "Only a finished image can be edited");
  return baseAssetId;
}

const imageBody = z
  .object({
    storeId: z.string(),
    productId: z.string(),
    useProductImage: z.boolean().default(true),
    size: z.enum(["1024x1024", "1024x1536", "1536x1024"]).default("1024x1024"),
  })
  .and(promptFields);

const videoBody = z
  .object({
    storeId: z.string(),
    productId: z.string(),
    seconds: z.enum(["4", "8", "12"]).default("8"),
    useProductImage: z.boolean().default(true),
    size: z.enum(["720x1280", "1280x720"]).default("720x1280"),
  })
  .and(promptFields);

type Start = {
  kind: "IMAGE" | "VIDEO";
  storeId: string;
  productId: string;
  needId?: string | null;
  /** Extra notes added to a need's prompt, or the whole prompt without a need. */
  notes: string;
  /** Used as is (a prompt edited in the review popup), instead of building one from the need. */
  fullPrompt?: string;
  title: string;
  input: JobInput;
};

/** The shared path for new, need and regenerated items: rules, daily cap, then the queue. */
async function start(req: Request, s: Start) {
  if (s.kind === "VIDEO") requireVideoGeneration();
  const product = await productFor(s.storeId, s.productId);
  s.input.baseAssetId = await checkBase(s.input.baseAssetId, product.id);
  const { keyword, need } = await claimKeyword(product.id, s.needId, s.kind);
  const prompt = s.fullPrompt || (need ? needPrompt(need, product, s.notes, s.kind) : s.notes);
  await takeQuota(req.user?.id, s.kind);
  try {
    return await enqueue({
      kind: s.kind, storeId: s.storeId, productId: product.id, prompt,
      model: s.kind === "IMAGE" ? imageModelName() : videoModelName(),
      title: s.title || need?.label || "", needId: need?.id ?? null, keyword,
      createdById: req.user?.id ?? null, input: s.input,
    });
  } catch (e) {
    await giveBackQuota(req.user?.id, s.kind);
    return keywordTaken(e);
  }
}

generate.post("/image", can("media.generate"), ah(async (req, res) => {
  const b = imageBody.parse(req.body);
  const asset = await start(req, {
    kind: "IMAGE", storeId: b.storeId, productId: b.productId, needId: b.needId, notes: b.prompt, fullPrompt: b.exactPrompt, title: b.title,
    input: { useProductImage: b.useProductImage, size: b.size, baseAssetId: b.baseAssetId },
  });
  res.status(202).json(asset);
}));

generate.post("/video", can("media.generate"), ah(async (req, res) => {
  const b = videoBody.parse(req.body);
  const asset = await start(req, {
    kind: "VIDEO", storeId: b.storeId, productId: b.productId, needId: b.needId, notes: b.prompt, fullPrompt: b.exactPrompt, title: b.title,
    input: { useProductImage: b.useProductImage, seconds: Number(b.seconds), shape: b.size, baseAssetId: b.baseAssetId },
  });
  res.status(202).json(asset);
}));

/**
 * Makes a new version of an item, with its prompt as is or as edited. An image (AI or uploaded)
 * is edited by default (`edit: true`): the new version starts from this one. A video, or an
 * image with `edit: false`, starts again from the product photo. The old version stays; the new
 * one has its own keyword, so the same per-need rules and daily cap apply.
 */
generate.post("/:id/regenerate", can("media.generate"), ah(async (req, res) => {
  const b = z
    .object({ prompt: z.string().trim().min(3).max(4000).optional(), edit: z.boolean().default(true) })
    .parse(req.body ?? {});
  const a = await db.asset.findUnique({ where: { id: String(req.params.id) } });
  if (!a) throw new HttpError(404, "Item not found");
  const prev = (a.jobInput ?? {}) as Partial<JobInput>;
  const editThis = b.edit && a.kind === "IMAGE" && !!a.filePath;
  // An upload's saved "prompt" is only its title or file name: it needs a real prompt to run.
  const prompt = b.prompt ?? (a.nextPrompt || (a.source === "AI" ? a.prompt : undefined));
  if (!prompt) throw new HttpError(400, "Write what to change in the prompt first");
  const asset = await start(req, {
    kind: a.kind as "IMAGE" | "VIDEO", storeId: a.storeId, productId: a.productId, needId: a.needId,
    notes: "", fullPrompt: prompt, title: a.title,
    input: {
      useProductImage: prev.useProductImage ?? true, size: prev.size, seconds: prev.seconds, shape: prev.shape,
      baseAssetId: editThis ? a.id : prev.baseAssetId,
    },
  });
  res.status(202).json(asset);
}));

/** Polled by the portal: the current state of up to 50 items, moving each one forward. */
generate.post("/status", can("media.view", "content.view"), ah(async (req, res) => {
  const { ids } = z.object({ ids: z.array(z.string().max(40)).max(50) }).parse(req.body);
  const items = await Promise.all(ids.map((id) => advance(id).catch(() => null)));
  res.json(items.filter(Boolean));
}));

/** One item's state (older pages call this for videos). */
generate.post("/video/:id/refresh", can("media.view", "content.view"), ah(async (req, res) => {
  const a = await advance(String(req.params.id));
  if (!a) throw new HttpError(404, "Item not found");
  res.json(a);
}));

/** What the portal can make now, so it only shows buttons that work. */
generate.get("/options", can("media.view", "content.view"), ah(async (_req, res) => {
  res.json({ video: videoGenerationOn() });
}));

/** Today's generations and uploads against the daily caps. */
generate.get("/quota", can("media.view", "content.view"), ah(async (req, res) => res.json(await quotaToday(req.user!.id))));
