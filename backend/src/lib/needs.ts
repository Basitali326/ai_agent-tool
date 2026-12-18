// Need-tagged media: each product has at most one live image and one live video per functional need.
// The keyword (product handle + need code + kind) is unique, so the same media is reused, never made twice.
import { Prisma } from "@prisma/client";
import { db } from "./db.js";
import { HttpError } from "./http.js";

/** Statuses that block making a new one: it exists, is waiting for review, or is being made. */
const LIVE = ["GENERATING", "PENDING", "APPROVED"];

export const mediaKeyword = (handle: string, needCode: string, kind: "IMAGE" | "VIDEO") =>
  `${handle}-${needCode}-${kind.toLowerCase()}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").slice(0, 190);

/**
 * Returns the keyword for a new product + need item, or throws 409 when a live one already exists.
 * A rejected or failed one gives its keyword up (it stays in history without it).
 */
export async function claimKeyword(productId: string, needId: string | undefined | null, kind: "IMAGE" | "VIDEO") {
  if (!needId) return { keyword: null, need: null };
  const [product, need] = await Promise.all([
    db.product.findUnique({ where: { id: productId }, select: { handle: true } }),
    db.need.findUnique({ where: { id: needId } }),
  ]);
  if (!product) throw new HttpError(404, "Product not found");
  if (!need || !need.active) throw new HttpError(404, "Need not found");
  const keyword = mediaKeyword(product.handle, need.code, kind);
  const existing = await db.asset.findUnique({ where: { keyword }, select: { id: true, status: true } });
  if (existing && LIVE.includes(existing.status))
    throw new HttpError(409, `This product already has a ${kind === "VIDEO" ? "video" : "image"} for "${need.label}" (${keyword}). It is reused, not made again. Reject or delete it first to make a new one.`);
  if (existing) await db.asset.update({ where: { id: existing.id }, data: { keyword: null } });
  return { keyword, need };
}

/** Turns a lost race on the unique keyword into the same 409 as claimKeyword. */
export function keywordTaken(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
    throw new HttpError(409, "Another item for this product and need was just created. Refresh the page.");
  throw e;
}

/** The AI prompt for a need: what the need must show, on this exact garment, plus the admin's own notes. */
export function needPrompt(need: { label: string; prompt: string }, productTitle: string, extra: string, kind: "IMAGE" | "VIDEO") {
  const base =
    kind === "VIDEO"
      ? `Short product video of the garment "${productTitle}" showing how it meets this need: ${need.label}.`
      : `Product photo of the garment "${productTitle}" showing how it meets this need: ${need.label}.`;
  return [base, need.prompt, extra.trim(), "Keep the garment's exact colour, fabric and pattern. Clean studio background, no text or logos."]
    .filter(Boolean)
    .join(" ")
    .slice(0, 3900);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** True when `term` appears in `text` as whole words (works for Arabic too). */
const hasWords = (text: string, term: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(term)}($|[^\\p{L}\\p{N}])`, "u").test(text);

/**
 * Matches a shopper's words to a need by its keywords, label and ID (English or Arabic).
 * An exact keyword wins; then the longest keyword found in the text; then the shortest label containing the text.
 */
export async function findNeed(text: string) {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (t.length < 2) return null;
  const needs = await db.need.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } });
  let best: { need: (typeof needs)[number]; score: number } | null = null;
  for (const n of needs) {
    const terms = [n.label, n.labelAr, ...n.keywords.split(",")].map((k) => k.trim().toLowerCase()).filter((k) => k.length > 1);
    const score = Math.max(
      0,
      ...terms.map((k) => (t === k ? 1000 : hasWords(t, k) ? 100 + k.length : t.length >= 4 && hasWords(k, t) ? (10 * t.length) / k.length : 0)),
    );
    if (score && (!best || score > best.score)) best = { need: n, score };
  }
  return best?.need ?? null;
}
