"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { Asset, CatalogProduct, Store } from "@/lib/types";
import { Alert, Badge, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import AssetGrid from "@/components/AssetGrid";

export default function Products() {
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [products, setProducts] = useState<CatalogProduct[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!storeId && stores.data?.[0]) setStoreId(stores.data[0].id);
  }, [stores.data, storeId]);

  useEffect(() => {
    if (!storeId) return;
    setProducts(null);
    setOpenId("");
    api<CatalogProduct[]>(`/stores/${storeId}/catalog`).then(setProducts).catch((e: Error) => setError(e.message));
  }, [storeId]);

  if (!stores.data) return <PageSkeleton />;
  if (stores.data.length === 0)
    return (
      <>
        <PageHeader title="Products" />
        <p className="text-sm text-slate-600">Add a store on the Stores page first.</p>
      </>
    );

  const store = stores.data.find((s) => s.id === storeId);
  const open = products?.find((p) => p.id === openId);

  return (
    <>
      <PageHeader title="Products" sub={store?.lastSyncAt ? `Last synced ${new Date(store.lastSyncAt).toLocaleString()}` : "Sync the store on the Stores page to load products."}>
        <select aria-label="Store" className="input w-56" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
          {stores.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </PageHeader>
      <Alert msg={error || stores.error} />
      {open && store && <ProductDetail key={open.id} product={open} shopDomain={store.shopDomain} onClose={() => setOpenId("")} />}

      {!products ? (
        <PageSkeleton />
      ) : products.length === 0 ? (
        <p className="text-sm text-slate-600">No products yet. Go to Stores and click Sync products.</p>
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-500">{products.length} products</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {products.map((p) => (
              <div key={p.id} className={`card flex flex-col gap-3 p-3 ${openId === p.id ? "ring-2 ring-slate-900" : ""}`}>
                <button onClick={() => { setOpenId(p.id === openId ? "" : p.id); window.scrollTo({ top: 0, behavior: "smooth" }); }} className="text-left" aria-expanded={openId === p.id}>
                  <div className="aspect-square overflow-hidden rounded-lg bg-slate-100">
                    {p.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt={p.title} loading="lazy" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="mt-2 flex items-start justify-between gap-2">
                    <p className="line-clamp-2 text-sm font-medium">{p.title}</p>
                    {p.status && p.status !== "ACTIVE" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{p.status.toLowerCase()}</span>}
                  </div>
                  <p className="text-sm text-slate-600">{p.price ?? ""}</p>
                  {p.tags && <p className="mt-1 line-clamp-1 text-xs text-slate-500">{p.tags}</p>}
                </button>
                <MediaSummary media={p.media} />
                <div className="mt-auto flex gap-2">
                  <Link className="btn-ghost flex-1 px-2" href={`/images?store=${storeId}&product=${encodeURIComponent(p.id)}`}>Generate image</Link>
                  <Link className="btn-ghost flex-1 px-2" href={`/videos?store=${storeId}&product=${encodeURIComponent(p.id)}`}>Generate video</Link>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

    </>
  );
}

function MediaSummary({ media }: { media: CatalogProduct["media"] }) {
  const parts = (["APPROVED", "PENDING", "GENERATING", "FAILED"] as const).filter((s) => media[s]);
  if (!parts.length) return <p className="text-xs text-slate-400">No AI media yet</p>;
  return (
    <div className="flex flex-wrap gap-1">
      {parts.map((s) => (
        <span key={s} className="inline-flex items-center gap-1 text-xs">
          <Badge s={s} />
          <span className="text-slate-600">{media[s]}</span>
        </span>
      ))}
    </div>
  );
}

function ProductDetail({ product, shopDomain, onClose }: { product: CatalogProduct; shopDomain: string; onClose: () => void }) {
  const assets = useLoad(useCallback(() => api<Asset[]>(`/assets?productId=${encodeURIComponent(product.id)}&take=100`), [product.id]));
  return (
    <section className="card mb-6 space-y-4" aria-label={`${product.title} details`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{product.title}</h2>
          <p className="text-sm text-slate-500">
            {[product.price, product.productType, product.status?.toLowerCase()].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex gap-2">
          <a className="btn-ghost" href={`https://${shopDomain}/products/${product.handle}`} target="_blank" rel="noreferrer">View on store</a>
          <button className="btn-ghost" onClick={onClose}>Close</button>
        </div>
      </div>
      {product.description && <p className="line-clamp-4 text-sm text-slate-700">{product.description}</p>}
      <h3 className="font-medium">AI images and videos</h3>
      <Alert msg={assets.error} />
      {!assets.data ? (
        <div className="skeleton h-40" />
      ) : (
        <AssetGrid assets={assets.data} />
      )}
      <p className="text-xs text-slate-500">Approve or reject pending items on the Approvals page.</p>
    </section>
  );
}
