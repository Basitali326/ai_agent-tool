// Store knowledge the chatbot answers from without calling the AI:
// Shopify policies and pages, uploaded files, Q&A examples, products, and cached answers.
import { randomBytes } from "node:crypto";
import { db } from "./db.js";
import { gql, storeCreds, syncProducts } from "./shopify.js";
import { importShopifyMedia } from "./shopifyMedia.js";

// ---------- text helpers ----------

const STOP = new Set(
  ("a an the and or but if of to in on at for from by with about as into is are was were be been am do does did have has had " +
    "i me my we our you your he she it its they them their this that these those there here what which who whom whose when where why how " +
    "can could would should will shall may might must please tell know want need like get got any some all much many more most " +
    "hi hello hey thanks thank ok okay yes no not just also very really is it there's what's i'm you're can't don't does doesn't").split(" "),
);

/** Lowercased, light-stemmed keywords (Latin and Arabic letters, digits). */
export function keywords(text: string) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const out = new Set<string>();
  for (const w of words) {
    if (w.length < 2 || STOP.has(w)) continue;
    out.add(stem(w));
  }
  return [...out];
}

function stem(w: string) {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("es") && /(ss|sh|ch|x)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  return w;
}

/** Share of the question's keywords found in the text (0..1). */
export function coverage(q: string[], text: string) {
  if (!q.length) return 0;
  const t = text.toLowerCase();
  return q.filter((k) => t.includes(k)).length / q.length;
}

/** Normalized form of a question, used as the cache key. */
export const normalize = (s: string) => keywords(s).sort().join(" ");

const decode = (s: string) =>
  s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** HTML to plain text, keeping paragraph breaks. */
export function htmlToText(html: string) {
  return decode(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/<\/(p|div|h[1-6]|li|tr|section)>|<br\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
}

/** Splits text into sections of about `size` characters on paragraph, then sentence, boundaries. */
export function chunkText(text: string, size = 700) {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const pieces = paras.flatMap((p) => (p.length <= size ? [p] : p.match(/[^.!?\n]+[.!?]*\s*/g) ?? [p]));
  const chunks: string[] = [];
  let cur = "";
  for (const piece of pieces) {
    if (cur && cur.length + piece.length > size) {
      chunks.push(cur.trim());
      cur = "";
    }
    cur += (cur ? "\n" : "") + piece;
    while (cur.length > size * 1.5) {
      chunks.push(cur.slice(0, size).trim());
      cur = cur.slice(size);
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

// ---------- storing ----------

export async function saveDoc(d: { storeId: string; kind: string; sourceId: string; title: string; url?: string | null; text: string }) {
  const chunks = chunkText(d.text);
  const doc = await db.knowledgeDoc.upsert({
    where: { storeId_kind_sourceId: { storeId: d.storeId, kind: d.kind, sourceId: d.sourceId } },
    create: { storeId: d.storeId, kind: d.kind, sourceId: d.sourceId, title: d.title, url: d.url ?? null, chars: d.text.length },
    update: { title: d.title, url: d.url ?? null, chars: d.text.length },
  });
  await db.$transaction([
    db.knowledgeChunk.deleteMany({ where: { docId: doc.id } }),
    db.knowledgeChunk.createMany({ data: chunks.map((text) => ({ docId: doc.id, storeId: d.storeId, text })) }),
  ]);
  return { doc, chunks: chunks.length };
}

export const newFileId = () => randomBytes(9).toString("base64url");

/** Cached answers go stale when knowledge changes. */
export const clearCache = (storeId?: string) => db.answerCache.deleteMany({ where: storeId ? { storeId } : {} });

// ---------- Shopify sync ----------

type Policy = { type: string; title: string; body: string; url: string };
type ShopInfo = {
  name: string; description: string | null; contactEmail: string; currencyCode: string; ianaTimezone: string;
  primaryDomain: { url: string }; shipsToCountries: string[];
  shopAddress: { phone: string | null; city: string | null; country: string | null } | null;
};
type Page = { id: string; title: string; handle: string; body: string; isPublished: boolean };

/** Pulls policies and published pages into knowledge. Each part reports its own error (e.g. a missing scope). */
export async function syncKnowledge(storeId: string) {
  const c = await storeCreds(storeId, { fresh: true });
  const result = { info: false, policies: 0, pages: 0, errors: [] as string[] };

  try {
    const { shop: s } = await gql<{ shop: ShopInfo }>(
      c,
      `query { shop { name description contactEmail currencyCode ianaTimezone primaryDomain { url }
        shipsToCountries shopAddress { phone city country } } }`,
    );
    const a = s.shopAddress;
    const text = [
      `Store name: ${s.name}`,
      s.description && `About the store: ${s.description}`,
      `Website: ${s.primaryDomain.url}`,
      `Contact email: ${s.contactEmail}`,
      a?.phone && `Contact phone: ${a.phone}`,
      (a?.city || a?.country) && `Location: ${[a?.city, a?.country].filter(Boolean).join(", ")}`,
      `Prices are in ${s.currencyCode}. Currency: ${s.currencyCode}.`,
      s.shipsToCountries.length && `We ship to these countries (shipping, delivery): ${s.shipsToCountries.join(", ")}`,
      `Time zone: ${s.ianaTimezone}`,
    ]
      .filter(Boolean)
      .join("\n");
    await saveDoc({ storeId, kind: "STORE", sourceId: "info", title: "Store information", url: s.primaryDomain.url, text });
    result.info = true;
  } catch (e) {
    result.errors.push(`Store information: ${(e as Error).message}`);
  }

  try {
    const d = await gql<{ shop: { shopPolicies: Policy[] } }>(c, `query { shop { shopPolicies { type title body url } } }`);
    const keep: string[] = [];
    for (const p of d.shop.shopPolicies) {
      const text = htmlToText(p.body);
      if (!text) continue;
      await saveDoc({ storeId, kind: "POLICY", sourceId: p.type, title: p.title, url: p.url, text });
      keep.push(p.type);
    }
    await db.knowledgeDoc.deleteMany({ where: { storeId, kind: "POLICY", sourceId: { notIn: keep } } });
    result.policies = keep.length;
  } catch (e) {
    result.errors.push(`Policies: ${(e as Error).message} (the app needs the read_legal_policies permission)`);
  }

  try {
    const store = await db.store.findUniqueOrThrow({ where: { id: storeId } });
    const keep: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i++) {
      const d: { pages: { nodes: Page[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await gql(
        c,
        `query Pages($cursor: String) {
          pages(first: 50, after: $cursor) {
            nodes { id title handle body isPublished }
            pageInfo { hasNextPage endCursor }
          }
        }`,
        { cursor },
      );
      for (const p of d.pages.nodes) {
        const text = htmlToText(p.body);
        if (!p.isPublished || !text) continue;
        await saveDoc({ storeId, kind: "PAGE", sourceId: p.id, title: p.title, url: `https://${store.shopDomain}/pages/${p.handle}`, text });
        keep.push(p.id);
      }
      if (!d.pages.pageInfo.hasNextPage) break;
      cursor = d.pages.pageInfo.endCursor;
    }
    await db.knowledgeDoc.deleteMany({ where: { storeId, kind: "PAGE", sourceId: { notIn: keep } } });
    result.pages = keep.length;
  } catch (e) {
    result.errors.push(`Pages: ${(e as Error).message} (the app needs the read_content permission)`);
  }

  await clearCache(storeId);
  return result;
}

// ---------- retrieval ----------

export type Hit = { text: string; title: string; url: string | null; score: number };

/** Best knowledge sections for a question, scored by keyword coverage. */
export async function searchKnowledge(storeId: string, q: string[], take = 4): Promise<Hit[]> {
  if (!q.length) return [];
  const rows = await db.knowledgeChunk.findMany({
    where: { storeId, OR: q.map((k) => ({ text: { contains: k, mode: "insensitive" as const } })) },
    include: { doc: { select: { title: true, url: true } } },
    take: 80,
  });
  return rows
    .map((r) => ({
      text: r.text,
      title: r.doc.title,
      url: r.doc.url,
      // Title words count too: "refund" should find the Refund policy.
      score: Math.min(1, coverage(q, r.text) + 0.25 * coverage(q, r.doc.title)),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, take);
}

/** Q&A examples ranked by how closely their question matches (Dice overlap of keywords). */
export async function matchFaq(q: string[], take = 5) {
  if (!q.length) return [];
  const all = await db.trainingExample.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
  return all
    .map((f) => {
      const fk = keywords(f.question);
      const shared = fk.filter((k) => q.includes(k)).length;
      return { ...f, score: fk.length ? (2 * shared) / (fk.length + q.length) : 0 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, take);
}

/** Products, store information, policies and pages in one go (button and daily cron). */
export async function syncStore(storeId: string) {
  const errors: string[] = [];
  let products = 0;
  try {
    await storeCreds(storeId, { fresh: true });
    products = await syncProducts(storeId);
  } catch (e) {
    errors.push(`Products: ${(e as Error).message}`);
  }
  // Library-first: product images and videos from Shopify are copied into the Library.
  let media = 0;
  if (products) {
    try {
      const m = await importShopifyMedia(storeId);
      media = m.imported;
      errors.push(...m.errors.slice(0, 5).map((e) => `Media: ${e}`));
    } catch (e) {
      errors.push(`Media: ${(e as Error).message}`);
    }
  }
  const k = await syncKnowledge(storeId);
  return { products, media, ...k, errors: [...errors, ...k.errors] };
}
