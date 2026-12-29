// Need-tagged media: each product can hold several images and videos per functional need
// (up to MEDIA_PER_NEED of each, default 6). Every item has its own unique keyword
// (product handle + need code + kind + number) that is never reused, and one approved item
// per product + need + kind is the "main" one that Noor shows.
// Strict rules against paying twice: while an item for a product + need + kind is queued or
// being made, another one cannot start. Noor shows what is saved (lib/needMedia.ts).
import { Prisma } from "@prisma/client";
import { db } from "./db.js";
import { HttpError } from "./http.js";
import { cached, invalidate } from "./cache.js";

type Kind = "IMAGE" | "VIDEO";

/** Statuses that count towards the per-need limit. */
const LIVE = ["QUEUED", "GENERATING", "PENDING", "APPROVED"];
/** Statuses of an item still being made. */
export const MAKING = ["QUEUED", "GENERATING"];
export const MEDIA_PER_NEED = Math.min(20, Math.max(1, Number(process.env.MEDIA_PER_NEED) || 6));

const NEEDS_KEY = "needs:active";
/** Active needs in list order, cached for 5 minutes (cleared when needs change). */
export const activeNeeds = () =>
  cached(NEEDS_KEY, 5 * 60_000, () => db.need.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] }));
export const needsChanged = () => invalidate(NEEDS_KEY);

export const mediaKeyword = (handle: string, needCode: string, kind: Kind, n = 1) =>
  `${handle}-${needCode}-${kind.toLowerCase()}${n > 1 ? `-${n}` : ""}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").slice(0, 190);

/**
 * Checks that a new item may be added for this product + need + kind and returns its keyword.
 * Throws 409 when one is still being made or the need already holds MEDIA_PER_NEED live items.
 */
export async function claimKeyword(productId: string, needId: string | undefined | null, kind: Kind) {
  if (!needId) return { keyword: null, need: null };
  const [product, need, items] = await Promise.all([
    db.product.findUnique({ where: { id: productId }, select: { handle: true } }),
    db.need.findUnique({ where: { id: needId } }),
    db.asset.findMany({ where: { productId, needId, kind }, select: { status: true, keyword: true } }),
  ]);
  if (!product) throw new HttpError(404, "Product not found");
  if (!need || !need.active) throw new HttpError(404, "Need not found");
  const noun = kind === "VIDEO" ? "video" : "image";
  if (items.some((a) => MAKING.includes(a.status)))
    throw new HttpError(409, `An ${noun} for "${need.label}" is still being made for this product. Wait for it to finish.`);
  if (items.filter((a) => LIVE.includes(a.status)).length >= MEDIA_PER_NEED)
    throw new HttpError(409, `"${need.label}" already has ${MEDIA_PER_NEED} ${noun}s for this product. Delete or reject one first.`);
  // Next free number: keywords are never reused, so a deleted item's number is skipped too.
  const used = new Set(items.map((a) => a.keyword).filter(Boolean));
  let n = items.length + 1;
  while (used.has(mediaKeyword(product.handle, need.code, kind, n))) n++;
  return { keyword: mediaKeyword(product.handle, need.code, kind, n), need };
}

/** Turns a lost race on the unique keyword into a 409. */
export function keywordTaken(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
    throw new HttpError(409, "Another item for this product and need was just created. Refresh the page.");
  throw e;
}

/** Makes `assetId` the main item of its product + need + kind (it must be approved). */
export async function setMain(assetId: string) {
  const a = await db.asset.findUnique({ where: { id: assetId }, select: { id: true, productId: true, needId: true, kind: true, status: true } });
  if (!a) throw new HttpError(404, "Asset not found");
  if (!a.needId) throw new HttpError(400, "Only need media has a main item");
  if (a.status !== "APPROVED") throw new HttpError(409, "Approve it before making it the main one");
  await db.$transaction([
    db.asset.updateMany({ where: { productId: a.productId, needId: a.needId, kind: a.kind, isMain: true, NOT: { id: a.id } }, data: { isMain: false } }),
    db.asset.update({ where: { id: a.id }, data: { isMain: true } }),
  ]);
}

/**
 * Keeps exactly one main item when approved ones exist: after an approve, unpublish, reject or
 * delete, the newest approved item becomes main if none is (or the main one is no longer approved).
 */
export async function ensureMain(productId: string, needId: string | null, kind: string) {
  if (!needId) return;
  const items = await db.asset.findMany({
    where: { productId, needId, kind },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, isMain: true },
  });
  const stale = items.filter((a) => a.isMain && a.status !== "APPROVED").map((a) => a.id);
  if (stale.length) await db.asset.updateMany({ where: { id: { in: stale } }, data: { isMain: false } });
  const approved = items.filter((a) => a.status === "APPROVED");
  if (approved.length && !approved.some((a) => a.isMain)) await setMain(approved[0].id);
}

type PromptNeed = { label: string; prompt: string; imagePrompt?: string; videoPrompt?: string };
type ProductInfo = { title: string; productType?: string | null; tags?: string | null };

/** Men's garments get a man in the scene; everything else a woman. */
const isMens = (p: ProductInfo) => /\b(kandura|kandoora|thobe|dishdasha|ghutra|men'?s|man|male|boy'?s?)\b/i.test(`${p.title} ${p.productType ?? ""} ${p.tags ?? ""}`);

const WOMENS = /\b(abayas?|sheilas?|shaylas?|jalabiyas?|hijabs?|wom[ae]n'?s?|female|ladies|girl'?s?)\b|عباي|شيل|نسائي/i;
/** Who a garment is made for, or null when the product data doesn't say. */
export function madeFor(p: ProductInfo): "men" | "women" | null {
  const men = isMens(p) || /كندور|رجالي/.test(`${p.title} ${p.productType ?? ""} ${p.tags ?? ""}`);
  const women = WOMENS.test(`${p.title} ${p.productType ?? ""} ${p.tags ?? ""}`);
  return men === women ? null : men ? "men" : "women";
}

/** Fills a need's prompt template for one product: the garment's name and who wears it. */
export function fillTemplate(template: string, product: ProductInfo) {
  const man = isMens(product);
  const words: Record<string, string> = {
    product: product.title,
    person: man ? "a smiling Emirati man in a white ghutra" : "a smiling Emirati woman in a beige hijab",
    she: man ? "he" : "she", She: man ? "He" : "She",
    her: man ? "his" : "her", Her: man ? "His" : "Her",
    him: man ? "him" : "her",
    herself: man ? "himself" : "herself",
  };
  return template
    .replace(/\{(\w+)\}/g, (m, k: string) => words[k] ?? m)
    // A sentence that starts with {person} needs a capital letter.
    .replace(/(^|[.!?]\s+)([a-z])/g, (_m, a: string, b: string) => a + b.toUpperCase());
}

/**
 * The AI prompt for a need on one product. A need with its own template (written per need: the
 * person, their disability described literally, the design solution and the action) uses it;
 * otherwise a generic prompt is built from what the need must achieve. Admin notes are added last.
 */
export function needPrompt(need: PromptNeed, product: ProductInfo | string, extra: string, kind: "IMAGE" | "VIDEO") {
  const p: ProductInfo = typeof product === "string" ? { title: product } : product;
  const template = kind === "VIDEO" ? need.videoPrompt : need.imagePrompt;
  if (template?.trim()) return [fillTemplate(template, p), extra.trim()].filter(Boolean).join(" ").slice(0, 3900);
  const productTitle = p.title;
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

type Matchable = { label: string; labelAr: string; keywords: string };

/**
 * Needs a shopper's words match, best first, by keywords, label and Arabic label (English or Arabic).
 * An exact keyword wins; then the longest keyword found in the text; then the shortest label containing the text.
 * When words were found in the text, needs that only contain the text are left out. `inText`: only the former.
 */
export function matchNeeds<N extends Matchable>(text: string, needs: N[], inText = false): N[] {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (t.length < 2) return [];
  const scored = needs
    .map((need) => {
      const terms = [need.label, need.labelAr, ...need.keywords.split(",")].map((k) => k.trim().toLowerCase()).filter((k) => k.length > 1);
      const score = Math.max(
        0,
        ...terms.map((k) => (t === k ? 1000 : hasWords(t, k) ? 100 + k.length : !inText && t.length >= 4 && hasWords(k, t) ? (10 * t.length) / k.length : 0)),
      );
      return { need, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  const found = scored.filter((x) => x.score >= 100);
  return (found.length ? found : scored.slice(0, 1)).map((x) => x.need);
}
