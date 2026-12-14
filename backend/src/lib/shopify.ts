// Shopify Admin GraphQL client. Stores connect with a legacy Admin API token (never expires)
// or a Dev Dashboard app's Client ID + secret (24h tokens, refreshed automatically).
import { db } from "./db.js";
import { decrypt, encrypt } from "./crypto.js";
import { env } from "./env.js";
import { HttpError } from "./http.js";
import { readUpload } from "./files.js";

type Creds = { shopDomain: string; token: string };

export async function gql<T>(c: Creds, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`https://${c.shopDomain}/admin/api/${env.shopifyApiVersion}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": c.token },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 401)
    throw new HttpError(400, "Shopify rejected the access token. Check the shop domain and that the token belongs to that store.");
  if (res.status === 403) throw new HttpError(400, "Shopify denied access. Check the app is installed on this store.");
  if (!res.ok) throw new HttpError(502, `Shopify error ${res.status}`);
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) throw new HttpError(502, json.errors.map((e) => e.message).join("; "));
  return json.data as T;
}

export const REQUIRED_SCOPES = ["read_products", "write_products", "write_files"];

/** Client credentials grant (Dev Dashboard apps in the same organization as the store). */
export async function fetchClientToken(shopDomain: string, clientId: string, clientSecret: string) {
  const res = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret }),
  });
  const text = await res.text();
  let j: { access_token?: string; expires_in?: number; error?: string; error_description?: string } = {};
  try {
    j = JSON.parse(text);
  } catch {
    /* HTML error page */
  }
  if (!res.ok || !j.access_token) {
    const why = `${j.error ?? ""} ${j.error_description ?? ""}`.trim() || `HTTP ${res.status}`;
    if (/shop_not_permitted/i.test(why))
      throw new HttpError(400, "Shopify: this store is not in the same organization as the app. Create the app in the Dev Dashboard of the organization that owns this store.");
    if (/application_cannot_be_found/i.test(why)) throw new HttpError(400, "Shopify: Client ID is wrong. Copy it again from Dev Dashboard → your app → Settings.");
    if (/client secret|invalid_client|unauthorized_client/i.test(why))
      throw new HttpError(400, "Shopify: Client secret is wrong. Copy it again from Dev Dashboard → your app → Settings (it starts with shpss_). Check your browser didn't auto-fill a saved password.");
    if (res.status === 404) throw new HttpError(400, "Shopify: store not found. Check the shop domain.");
    throw new HttpError(400, `Shopify refused the client credentials (${why}). Is the app released and installed on this store?`);
  }
  return { token: j.access_token, expiresAt: new Date(Date.now() + (j.expires_in ?? 86399) * 1000) };
}

/** Current token for a store; refreshes client-credentials tokens 10 minutes before expiry. */
export async function storeCreds(storeId: string, opts: { fresh?: boolean } = {}): Promise<Creds> {
  const s = await db.store.findUnique({ where: { id: storeId } });
  if (!s) throw new HttpError(404, "Store not found");
  if (s.clientId && s.clientSecretEnc && (opts.fresh || !s.tokenExpiresAt || s.tokenExpiresAt.getTime() < Date.now() + 10 * 60_000)) {
    const t = await fetchClientToken(s.shopDomain, s.clientId, decrypt(s.clientSecretEnc));
    await db.store.update({ where: { id: s.id }, data: { tokenEnc: encrypt(t.token), tokenExpiresAt: t.expiresAt } });
    return { shopDomain: s.shopDomain, token: t.token };
  }
  return { shopDomain: s.shopDomain, token: decrypt(s.tokenEnc) };
}

/** Checks the token works and has the scopes the portal needs. Returns the shop name. */
export async function testConnection(c: Creds) {
  const d = await gql<{ shop: { name: string }; currentAppInstallation: { accessScopes: { handle: string }[] } }>(
    c,
    `{ shop { name } currentAppInstallation { accessScopes { handle } } }`,
  );
  const have = new Set(d.currentAppInstallation.accessScopes.map((x) => x.handle));
  const missing = REQUIRED_SCOPES.filter((x) => !have.has(x));
  if (missing.length) throw new HttpError(400, `Connected to "${d.shop.name}" but the app is missing scopes: ${missing.join(", ")}. Add them, release a new version and approve it in the store.`);
  return d.shop.name;
}

export async function syncProducts(storeId: string) {
  const c = await storeCreds(storeId);
  let after: string | null = null;
  let count = 0;
  const seen: string[] = [];
  do {
    type Page = {
      products: {
        nodes: {
          id: string; title: string; handle: string; description: string; productType: string; tags: string[]; status: string;
          onlineStoreUrl: string | null;
          priceRangeV2: { minVariantPrice: { amount: string; currencyCode: string } };
          featuredMedia: { preview: { image: { url: string } | null } | null } | null;
        }[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    };
    const d: Page = await gql<Page>(
      c,
      `query($after: String) { products(first: 100, after: $after) {
        nodes { id title handle description(truncateAt: 1500) productType tags status onlineStoreUrl
          priceRangeV2 { minVariantPrice { amount currencyCode } }
          featuredMedia { preview { image { url } } } }
        pageInfo { hasNextPage endCursor } } }`,
      { after },
    );
    for (const p of d.products.nodes) {
      const m = p.priceRangeV2.minVariantPrice;
      const data = {
        storeId, title: p.title, handle: p.handle, imageUrl: p.featuredMedia?.preview?.image?.url ?? null,
        description: p.description, productType: p.productType, tags: p.tags.join(", "),
        // Active but not on the online store = no product page, so the chat must not link to it.
        status: p.status === "ACTIVE" && !p.onlineStoreUrl ? "UNPUBLISHED" : p.status,
        price: `${m.amount} ${m.currencyCode}`,
      };
      await db.product.upsert({ where: { id: p.id }, create: { id: p.id, ...data }, update: data });
      seen.push(p.id);
      count++;
    }
    after = d.products.pageInfo.hasNextPage ? d.products.pageInfo.endCursor : null;
  } while (after);
  // Products deleted in Shopify are removed from the portal too (their media and questions cascade).
  const removed = await db.product.deleteMany({ where: { storeId, id: { notIn: seen } } });
  if (removed.count) console.log(`sync ${storeId}: removed ${removed.count} products deleted in Shopify`);
  await db.store.update({ where: { id: storeId }, data: { lastSyncAt: new Date() } });
  return count;
}

type UserErrors = { field?: string[]; message: string }[];

/** Uploads a local image/video to Shopify and attaches it to the product. Returns the media id. */
export async function publishMedia(opts: {
  storeId: string;
  productId: string;
  kind: "IMAGE" | "VIDEO";
  filePath: string;
  alt: string;
}) {
  const c = await storeCreds(opts.storeId);
  const isVideo = opts.kind === "VIDEO";
  const filename = opts.filePath.split("/").pop()!.split("?")[0];
  const mimeType = isVideo ? "video/mp4" : "image/png";
  const bytes = await readUpload(opts.filePath);
  const fileSize = bytes.length;

  const staged = await gql<{
    stagedUploadsCreate: {
      stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[];
      userErrors: UserErrors;
    };
  }>(
    c,
    `mutation($input: [StagedUploadInput!]!) { stagedUploadsCreate(input: $input) {
      stagedTargets { url resourceUrl parameters { name value } } userErrors { field message } } }`,
    { input: [{ resource: opts.kind, filename, mimeType, httpMethod: "POST", fileSize: String(fileSize) }] },
  );
  const target = staged.stagedUploadsCreate.stagedTargets[0];
  if (!target) throw new HttpError(502, staged.stagedUploadsCreate.userErrors.map((e) => e.message).join("; ") || "Staged upload failed");

  const form = new FormData();
  for (const p of target.parameters) form.append(p.name, p.value);
  form.append("file", new Blob([bytes], { type: mimeType }), filename);
  const up = await fetch(target.url, { method: "POST", body: form });
  if (!up.ok) throw new HttpError(502, `Upload to Shopify storage failed (${up.status})`);

  const res = await gql<{
    productUpdate: { product: { media: { nodes: { id: string }[] } } | null; userErrors: UserErrors };
  }>(
    c,
    `mutation($product: ProductUpdateInput!, $media: [CreateMediaInput!]) {
      productUpdate(product: $product, media: $media) {
        product { media(first: 250) { nodes { id } } } userErrors { field message } } }`,
    {
      product: { id: opts.productId },
      media: [{ originalSource: target.resourceUrl, mediaContentType: opts.kind, alt: opts.alt.slice(0, 500) }],
    },
  );
  const errs = res.productUpdate.userErrors;
  // The new media is appended last. (media(last: N) without a cursor is rejected by newer API versions.)
  const mediaId = res.productUpdate.product?.media.nodes.at(-1)?.id;
  if (errs.length || !mediaId) throw new HttpError(502, errs.map((e) => e.message).join("; ") || "Attaching media failed");
  return mediaId;
}

export async function unpublishMedia(storeId: string, mediaId: string) {
  const c = await storeCreds(storeId);
  const res = await gql<{ fileDelete: { userErrors: UserErrors } }>(
    c,
    `mutation($ids: [ID!]!) { fileDelete(fileIds: $ids) { userErrors { field message } } }`,
    { ids: [mediaId] },
  );
  const errs = res.fileDelete.userErrors;
  if (errs.length) throw new HttpError(502, errs.map((e) => e.message).join("; "));
}
