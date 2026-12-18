// Background generation queue. A generate request only saves the item as QUEUED and answers at
// once; the work runs after the response (Vercel waitUntil, or simply later in a long-running
// server). The portal polls /api/generate/status, which also moves videos forward and restarts
// a queued job whose start was lost. Paid work is never retried on its own: a job that dies
// half way is marked FAILED and the person decides whether to make it again.
import { waitUntil } from "@vercel/functions";
import type { Asset } from "@prisma/client";
import { db } from "./db.js";
import { saveFile } from "./files.js";
import { addAssetToLibrary } from "./library.js";
import { generateImage, startVideo, videoStatus, type ImageSize, type VideoShape } from "./mediaAi.js";
import { giveBackQuota } from "./quota.js";
import { invalidate } from "./cache.js";

export type JobInput = { useProductImage: boolean; size?: ImageSize; seconds?: number; shape?: VideoShape };

/** A queued job not picked up after this long is started again by the next status check. */
const QUEUED_RESTART_MS = 15_000;
/** An image still "generating" after this long died with its server (Vercel stops at 300 s). */
const IMAGE_STALE_MS = 6 * 60_000;

/** Product lists show media counts, so they are cleared when an item changes. */
export const contentChanged = () => invalidate("content:");

/** Saves a new item as QUEUED and starts it after the response. */
export async function enqueue(data: {
  kind: "IMAGE" | "VIDEO";
  storeId: string;
  productId: string;
  prompt: string;
  model: string;
  title: string;
  needId: string | null;
  keyword: string | null;
  createdById: string | null;
  input: JobInput;
}) {
  const { input, ...rest } = data;
  const asset = await db.asset.create({ data: { ...rest, status: "QUEUED", jobInput: input } });
  kick(asset.id);
  contentChanged();
  return asset;
}

/** Runs the job after the response without blocking it. */
function kick(id: string) {
  const run = runJob(id).catch((e) => console.error("job", id, e));
  waitUntil(run);
}

/** Takes the job if it is still queued; only one worker ever gets it. */
async function claim(id: string) {
  const r = await db.asset.updateMany({ where: { id, status: "QUEUED" }, data: { status: "GENERATING", lockedAt: new Date() } });
  return r.count === 1;
}

async function fail(a: Pick<Asset, "id" | "kind" | "createdById">, error: string) {
  await db.asset.update({ where: { id: a.id }, data: { status: "FAILED", error: error.slice(0, 500), lockedAt: null } });
  await giveBackQuota(a.createdById, a.kind as "IMAGE" | "VIDEO");
  contentChanged();
}

async function runJob(id: string) {
  if (!(await claim(id))) return;
  const a = await db.asset.findUnique({ where: { id }, include: { product: { select: { imageUrl: true } } } });
  if (!a) return;
  const input = (a.jobInput ?? { useProductImage: true }) as JobInput;
  const productImageUrl = input.useProductImage ? a.product.imageUrl : null;
  try {
    if (a.kind === "IMAGE") {
      const png = await generateImage(a.prompt, input.size ?? "1024x1024", productImageUrl);
      const filePath = await saveFile("images", `${a.id}.png`, png, "image/png");
      const saved = await db.asset.update({ where: { id }, data: { status: "PENDING", filePath, lockedAt: null } });
      await addAssetToLibrary(saved, { mimeType: "image/png", size: png.length, data: png });
    } else {
      const jobId = await startVideo({ prompt: a.prompt, seconds: input.seconds ?? 8, shape: input.shape ?? "720x1280", productImageUrl });
      await db.asset.update({ where: { id }, data: { openaiJobId: jobId } });
    }
    contentChanged();
  } catch (e) {
    await fail(a, (e as Error).message || "Generation failed");
  }
}

/**
 * Moves one item forward and returns it fresh: restarts a queued job whose start was lost,
 * fails an image job that died, and checks a running video (saving the MP4 when it is ready).
 */
export async function advance(id: string): Promise<(Asset & { progress?: number }) | null> {
  const a = await db.asset.findUnique({ where: { id } });
  if (!a) return null;
  const age = Date.now() - (a.lockedAt ?? a.updatedAt).getTime();

  if (a.status === "QUEUED") {
    if (age > QUEUED_RESTART_MS) kick(a.id);
    return a;
  }
  if (a.status !== "GENERATING") return a;
  if (!a.openaiJobId) {
    if (a.kind === "IMAGE" && age > IMAGE_STALE_MS) {
      await fail(a, "The image took too long and was stopped. Try again.");
      return db.asset.findUnique({ where: { id } });
    }
    return a;
  }

  const st = await videoStatus(a.openaiJobId);
  if (st.state === "running") return { ...a, progress: st.progress ?? 0 };
  if (st.state === "failed") {
    await fail(a, st.error);
    return db.asset.findUnique({ where: { id } });
  }
  // Two status checks can finish together: only the one that moves it out of GENERATING saves it.
  const filePath = await saveFile("videos", `${a.id}.mp4`, st.mp4, "video/mp4");
  const moved = await db.asset.updateMany({ where: { id, status: "GENERATING" }, data: { status: "PENDING", filePath, lockedAt: null } });
  const saved = await db.asset.findUniqueOrThrow({ where: { id } });
  if (moved.count) {
    await addAssetToLibrary(saved, { mimeType: "video/mp4", size: st.mp4.length });
    contentChanged();
  }
  return saved;
}
