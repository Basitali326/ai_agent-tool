// What Noor knows about our saved media. The AI understands the shopper itself: before every answer it gets the
// whole functional needs list and what is saved per piece (needsBrief), and picks needs by meaning, not by words.
//  1. approved media of the needs it picked, on the piece they are talking about;
//  2. else, when the main need has nothing saved: the request is noted for the team (MediaRequest) and, when
//     SHOPPER_GENERATION=on, a new image is made and shown in the chat as soon as it is ready, marked as an
//     AI preview. It must first pass an automatic check (lib/previewCheck.ts), and it also waits in Approvals:
//     approving makes it the saved photo, rejecting takes it away from shoppers;
//  3. else, other pieces that have it, offered by name.
// The shopper's own words never go into an AI prompt: only a need from the Needs list can start an image.
import { plainNeed } from "./device.js";
import { db } from "./db.js";
import { imageModelName } from "./mediaAi.js";
import { activeNeeds, claimKeyword, madeFor, MAKING, needPrompt } from "./needs.js";
import { enqueue } from "./jobs.js";
import { giveBackQuota, SHOPPERS, takeShopperQuota } from "./quota.js";

type Kind = "IMAGE" | "VIDEO";
type NeedRef = { id: string; label: string };
type Saved = { needId: string | null; productId: string; kind: string };

/**
 * The best matching need that has approved media on this piece, with its image and its video.
 * `matches` is best first, `approved` has main items first.
 */
export function pickMedia<N extends NeedRef, A extends Saved>(matches: N[], approved: A[], productId: string) {
  for (const need of matches) {
    const items = (["IMAGE", "VIDEO"] as Kind[])
      .map((k) => approved.find((a) => a.productId === productId && a.needId === need.id && a.kind === k))
      .filter((a) => !!a) as A[];
    if (items.length) return { need, items };
  }
  return null;
}

/**
 * True when another piece has come up by name: in the shopper's message or in Noor's last reply (so a "yes" to
 * "Would you like to see the Pearl Vine Abaya?" counts). Words shared with the piece on the page don't count.
 */
export function pieceNamed(title: string, pageTitle: string, texts: string[]) {
  const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  const page = new Set(wordsOf(pageTitle));
  const own = wordsOf(title).filter((w) => !page.has(w));
  const said = new Set(texts.flatMap(wordsOf));
  return own.length ? own.some((w) => said.has(w)) : texts.some((t) => t.toLowerCase().includes(title.toLowerCase()));
}

/** Other pieces with approved media for these needs, to offer by name. */
export async function otherPieces(storeId: string, needIds: string[], exceptProductId?: string) {
  if (!needIds.length) return [];
  return db.product.findMany({
    where: {
      storeId, status: "ACTIVE",
      ...(exceptProductId ? { id: { not: exceptProductId } } : {}),
      assets: { some: { status: "APPROVED", needId: { in: needIds } } },
    },
    select: { id: true, title: true, productType: true, tags: true },
    orderBy: { title: "asc" },
    take: 4,
  });
}

type Titled = { id: string; title: string };

/**
 * The piece a chat is about when the page doesn't say: the last message that names exactly one piece, or whose
 * photos are all of one piece. Null when several were named last, so nobody has chosen yet.
 */
export function pieceInChat<P extends Titled>(pieces: P[], lines: { content: string; cards?: string }[]): P | null {
  for (const line of [...lines].reverse()) {
    const text = line.content.toLowerCase();
    // Longest title first and taken out of the text, so "Abaya Set" doesn't also count as "Abaya".
    let rest = text;
    const named = [...pieces].sort((a, b) => b.title.length - a.title.length).filter((p) => {
      const t = p.title.toLowerCase();
      if (!t || !rest.includes(t)) return false;
      rest = rest.split(t).join(" ");
      return true;
    });
    if (named.length) return named.length === 1 ? named[0] : null;
    const shown = [...new Set([...(line.cards ?? "").matchAll(/"productTitle":"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string))];
    if (shown.length === 1) return pieces.find((p) => p.title === shown[0]) ?? null;
  }
  return null;
}

type BriefNeed = { id: string; code: string; label: string; keywords: string };
type BriefPiece = { id: string; title: string; productType?: string | null; tags?: string | null; assets: { needId: string | null; kind: string }[] };

/** A few of a need's words. English only: Arabic ones in the prompt made Noor answer English shoppers in Arabic. */
const examples = (words: string) => {
  const list = words.split(",").map((k) => k.trim()).filter((k) => k && !/[\u0600-\u06FF]/.test(k)).slice(0, 5);
  return list.length ? ` (${list.join(", ")})` : "";
};

/** The needs list and what is saved per piece, for the system prompt. `current` is the piece the chat is about. */
export function needsBrief(needs: BriefNeed[], pieces: BriefPiece[], current: Titled | null) {
  const savedOf = (p: BriefPiece) =>
    needs
      .map((n) => ({ n, kinds: [...new Set(p.assets.filter((a) => a.needId === n.id).map((a) => (a.kind === "VIDEO" ? "video" : "photo")))].sort() }))
      .filter((x) => x.kinds.length)
      .map((x) => `${x.n.code} (${x.kinds.join(" and ")})`)
      .join(", ");
  const line = (p: BriefPiece) => `- ${p.title} (id: ${p.id}, made for: ${madeFor({ title: p.title, productType: p.productType, tags: p.tags }) ?? "not stated"}): ${savedOf(p)}`;
  const here = current && pieces.find((p) => p.id === current.id);
  return [
    "Functional needs we design for, as code: name (examples of what people say; there are many other ways to say it):",
    ...needs.map((n) => `- ${n.code}: ${n.label}${examples(n.keywords)}`),
    "",
    current ? `The chat is now about: ${current.title} (id: ${current.id}). Saved photos and videos of it: ${(here && savedOf(here)) || "none"}.` : "No single piece is chosen yet.",
    "Saved photos and videos per piece:",
    ...(pieces.length ? pieces.map(line) : ["- none"]),
    "",
    "Work out what the shopper means, in any language, spelling or wording, and pick the needs yourself from the list by meaning. The examples are not a filter.",
    "This is data for you. Never write a code or an id to the shopper: use the plain name of the need.",
  ].join("\n");
}

/** What our own data holds, looked up before Noor answers: needs, saved media per piece, and the piece in the chat. */
export async function ownData(storeId: string, pageProduct: Titled | null, lines: { content: string; cards?: string }[]) {
  const [needs, products] = await Promise.all([
    activeNeeds(),
    db.product.findMany({
      where: { storeId, status: "ACTIVE" },
      select: { id: true, title: true, productType: true, tags: true, assets: { where: { status: "APPROVED", needId: { not: null } }, select: { needId: true, kind: true } } },
      orderBy: { title: "asc" },
    }),
  ]);
  const current = pieceInChat(products, lines) ?? pageProduct;
  // Pieces without saved media are left out, and the list is capped so the prompt stays short.
  const withMedia = products.filter((p) => p.assets.length);
  const first = withMedia.filter((p) => p.id === current?.id);
  return needsBrief(needs.map(plainNeed), [...first, ...withMedia.filter((p) => p.id !== current?.id)].slice(0, 20), current);
}

/** Shopper words kept for the team: short, on one line, without phone numbers or email addresses. */
export const cleanWords = (s: string) =>
  s.replace(/\S+@\S+/g, "").replace(/\+?\d[\d\s-]{5,}\d/g, "").replace(/\s+/g, " ").trim().slice(0, 80);

/**
 * Notes that a shopper asked to see something we have no approved media for. The same piece and need is one
 * row with a count. Never throws: the chat goes on whatever happens here.
 */
export async function noteMissing(opts: { storeId: string; productId: string; need: NeedRef | null; words: string }) {
  try {
    const words = cleanWords(opts.words);
    if (!opts.need && words.length < 3) return;
    const key = `${opts.productId}|${opts.need ? opts.need.id : `words:${words.toLowerCase()}`}`;
    await db.mediaRequest.upsert({
      where: { storeId_key: { storeId: opts.storeId, key } },
      create: { storeId: opts.storeId, key, productId: opts.productId, needId: opts.need?.id ?? null, words },
      update: { count: { increment: 1 }, words },
    });
  } catch (e) {
    console.error("media request", e);
  }
}

/** SHOPPER_GENERATION=on makes a new image when our data has nothing for a request. Anything else = off. */
export const shopperGenerationOn = () => (process.env.SHOPPER_GENERATION ?? "").trim().toLowerCase() === "on";

/** Tries per piece and need. After that a person decides: they are in Approvals with the reason. */
const TRIES = 2;

/**
 * The AI preview for a need on a piece: one already made or being made is used again, so the same thing is
 * paid for once; otherwise a new image is queued. Null when none can be made (switched off, a cap is
 * reached, no product photo to start from, or earlier tries were not good enough).
 */
export async function previewFor(opts: { storeId: string; productId: string; needId: string; visitorId?: string }) {
  if (!shopperGenerationOn() || !opts.visitorId) return null;
  const { storeId, productId, needId } = opts;
  try {
    const items = await db.asset.findMany({
      where: { storeId, productId, needId, kind: "IMAGE", OR: [{ createdById: SHOPPERS }, { status: "REJECTED" }] },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, previewAt: true, createdById: true, nextPrompt: true, updatedAt: true },
    });
    const mine = items.filter((a) => a.createdById === SHOPPERS);
    const ready = mine.find((a) => a.status === "PENDING" && a.previewAt);
    if (ready) return { id: ready.id, making: false };
    const making = mine.find((a) => MAKING.includes(a.status));
    if (making) return { id: making.id, making: true };
    // A technical failure (the AI was down) only counts for a day.
    const dayAgo = Date.now() - 24 * 60 * 60_000;
    if (mine.filter((a) => a.status !== "FAILED" || a.updatedAt.getTime() > dayAgo).length >= TRIES) return null;

    const product = await db.product.findFirst({ where: { id: productId, storeId, status: "ACTIVE" } });
    if (!product?.imageUrl) return null; // without the real photo the AI would invent a garment
    const { keyword, need } = await claimKeyword(productId, needId, "IMAGE");
    if (!need || !(await takeShopperQuota(opts.visitorId))) return null;
    try {
      const a = await enqueue({
        kind: "IMAGE", storeId, productId,
        // A prompt improved from a reviewer's comment is better than the first one.
        prompt: items.find((x) => x.status === "REJECTED" && x.nextPrompt)?.nextPrompt || needPrompt(need, product, "", "IMAGE"),
        model: imageModelName(), title: need.label, needId, keyword, createdById: SHOPPERS,
        input: { useProductImage: true },
      });
      return { id: a.id, making: true };
    } catch (e) {
      // Two shoppers asked at the same moment: the unique keyword lets only one through.
      await Promise.all([giveBackQuota(SHOPPERS, "IMAGE"), giveBackQuota(`visitor:${opts.visitorId}`, "IMAGE")]);
      throw e;
    }
  } catch (e) {
    console.error("shopper preview", (e as Error).message);
    return null;
  }
}

/** What a shopper may see: approved media, and AI previews made for a request that passed the check. */
export const shownToShoppers = { OR: [{ status: "APPROVED" }, { status: "PENDING", previewAt: { not: null } }] };

/** Open requests for the portal, most asked first: those whose need still has no approved media on the piece. */
export async function openRequests() {
  const rows = await db.mediaRequest.findMany({
    where: { dismissedAt: null, product: { status: "ACTIVE" } },
    orderBy: [{ count: "desc" }, { updatedAt: "desc" }],
    include: { product: { select: { title: true, handle: true, imageUrl: true } }, need: { select: { label: true } } },
    take: 200,
  });
  const needIds = [...new Set(rows.map((r) => r.needId).filter((x): x is string => !!x))];
  const items = needIds.length
    ? await db.asset.findMany({
        where: { needId: { in: needIds }, productId: { in: rows.map((r) => r.productId) }, status: { in: ["QUEUED", "GENERATING", "PENDING", "APPROVED"] } },
        select: { needId: true, productId: true, status: true, previewAt: true },
      })
    : [];
  return rows.flatMap((r) => {
    const mine = r.needId ? items.filter((a) => a.needId === r.needId && a.productId === r.productId) : [];
    if (mine.some((a) => a.status === "APPROVED")) return [];
    return [{ id: r.id, words: r.words, count: r.count, lastAskedAt: r.updatedAt, product: r.product, need: r.need, waiting: mine.length, preview: mine.some((a) => a.status === "PENDING" && a.previewAt) }];
  });
}
