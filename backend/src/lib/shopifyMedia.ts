// Imports every product image and video from Shopify into the Library (Library-first: the portal keeps its own copy).
// Safe to run again: each Shopify media id is imported once, and media the portal itself published is skipped.
import { db } from "./db.js";
import { gql, storeCreds } from "./shopify.js";
import { addToLibrary, isAllowedType } from "./library.js";

type MediaNode = {
  id: string;
  alt: string | null;
  mediaContentType: string;
  image?: { url: string } | null;
  mimeType?: string | null;
  sources?: { url: string; mimeType: string; height: number }[];
};
type Page = {
  products: {
    nodes: { id: string; title: string; handle: string; media: { nodes: MediaNode[] } }[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
};

const QUERY = `query($after: String) { products(first: 25, after: $after) {
  nodes { id title handle media(first: 50) { nodes {
    id alt mediaContentType
    ... on MediaImage { image { url } mimeType }
    ... on Video { sources { url mimeType height } }
  } } }
  pageInfo { hasNextPage endCursor } } }`;

/** The file to download for a media item, or null for types the Library doesn't keep (3D models, YouTube links). */
function source(m: MediaNode) {
  if (m.mediaContentType === "IMAGE" && m.image?.url) return { url: m.image.url, mimeType: m.mimeType ?? "" };
  if (m.mediaContentType === "VIDEO" && m.sources?.length) {
    const mp4 = m.sources.filter((s) => s.mimeType === "video/mp4").sort((a, b) => b.height - a.height)[0];
    return mp4 ? { url: mp4.url, mimeType: "video/mp4" } : null;
  }
  return null;
}

const fileName = (url: string, fallback: string) => decodeURIComponent(new URL(url).pathname.split("/").pop() || "") || fallback;

export async function importShopifyMedia(storeId: string) {
  const c = await storeCreds(storeId);
  const result = { imported: 0, skipped: 0, errors: [] as string[] };
  let after: string | null = null;
  do {
    const d: Page = await gql<Page>(c, QUERY, { after });
    const ids = d.products.nodes.flatMap((p) => p.media.nodes.map((m) => m.id));
    const [have, ours] = await Promise.all([
      db.mediaFile.findMany({ where: { externalId: { in: ids } }, select: { externalId: true } }),
      db.asset.findMany({ where: { shopifyMediaId: { in: ids } }, select: { shopifyMediaId: true } }),
    ]);
    const skip = new Set([...have.map((x) => x.externalId), ...ours.map((x) => x.shopifyMediaId)]);
    const known = new Set((await db.product.findMany({ where: { storeId, id: { in: d.products.nodes.map((p) => p.id) } }, select: { id: true } })).map((p) => p.id));

    for (const p of d.products.nodes) {
      for (const [i, m] of p.media.nodes.entries()) {
        const src = source(m);
        if (skip.has(m.id) || !src) {
          result.skipped++;
          continue;
        }
        try {
          const res = await fetch(src.url);
          if (!res.ok) throw new Error(`download failed (${res.status})`);
          const type = (src.mimeType || res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
          if (!isAllowedType(type)) throw new Error(`type ${type || "unknown"} not kept`);
          await addToLibrary({
            data: Buffer.from(await res.arrayBuffer()),
            name: fileName(src.url, `${p.handle}-${i + 1}`),
            mimeType: type,
            folder: "Shopify",
            tags: [p.handle],
            alt: m.alt ?? p.title,
            source: "SHOPIFY",
            storeId,
            productId: known.has(p.id) ? p.id : null,
            externalId: m.id,
          });
          result.imported++;
        } catch (e) {
          result.errors.push(`${p.title}: ${(e as Error).message}`);
        }
      }
    }
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  return result;
}
