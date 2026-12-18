"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { ContentProduct, MediaCounts, Paged, Store } from "@/lib/types";
import { Alert, PageHeader, useDebounced, useLoad } from "@/components/ui";
import Pagination from "@/components/Pagination";

const PAGE_SIZE = 24;

/** "3 approved · 1 waiting" for a product card. */
function MediaLine({ m }: { m: MediaCounts }) {
  const parts = [
    m.APPROVED && `${m.APPROVED} approved`,
    m.PENDING && `${m.PENDING} waiting`,
    m.GENERATING && `${m.GENERATING} making`,
  ].filter(Boolean);
  return <p className="text-xs text-slate-500">{parts.length ? parts.join(" · ") : "No media yet"}</p>;
}

/** Content home: the store on top, its synced products below with search. A product opens its own page. */
export default function Content() {
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<ContentProduct> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!storeId && stores.data?.[0]) setStoreId(stores.data[0].id);
  }, [stores.data, storeId]);
  useEffect(() => setPage(1), [storeId, q]);

  useEffect(() => {
    if (!storeId) return;
    const p = new URLSearchParams({ storeId, page: String(page), pageSize: String(PAGE_SIZE) });
    if (q) p.set("q", q);
    let live = true;
    api<Paged<ContentProduct>>(`/content/products?${p}`)
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [storeId, page, q]);

  const store = stores.data?.find((s) => s.id === storeId);

  return (
    <>
      <PageHeader title="Content" sub="Pick a product to make or upload its images and videos for each need. Noor shows the approved ones to shoppers." />
      <Alert msg={error || stores.error} />
      {stores.data?.length === 0 ? (
        <div className="card text-sm text-slate-600">Add a store on the <Link className="underline" href="/stores">Stores</Link> page first.</div>
      ) : (
        <>
          <div className="card mb-6 flex flex-wrap items-center gap-4">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-brand text-lg font-semibold text-white">{store?.name.charAt(0) ?? "…"}</div>
            <div className="min-w-40 flex-1">
              {stores.data && stores.data.length > 1 ? (
                <select aria-label="Store" className="input w-auto font-semibold" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                  {stores.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              ) : (
                <p className="text-lg font-semibold">{store?.name ?? "Loading…"}</p>
              )}
              <p className="text-xs text-slate-500">
                {store ? `${store.shopDomain} · ${store._count.products} products · ${store.lastSyncAt ? `synced ${new Date(store.lastSyncAt).toLocaleString()}` : "not synced yet"}` : ""}
              </p>
            </div>
            <input type="search" aria-label="Search products" className="input max-w-72" placeholder="Search products…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>

          {!data ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => <div key={i} className="skeleton aspect-[4/5]" />)}
            </div>
          ) : data.items.length === 0 ? (
            <div className="card text-center text-sm text-slate-500">{q ? `No products match "${q}".` : "No products yet. Sync the store on the Stores page."}</div>
          ) : (
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {data.items.map((p) => (
                <li key={p.id}>
                  <Link
                    href={`/content/${encodeURIComponent(p.handle)}?store=${storeId}`}
                    className="block overflow-hidden rounded-xl border border-slate-200 bg-white transition hover:border-slate-400"
                  >
                    <div className="aspect-[4/5] bg-slate-100">
                      {p.imageUrl ? <img src={p.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-xs text-slate-400">No photo</div>}
                    </div>
                    <div className="space-y-0.5 p-3">
                      <p className="truncate text-sm font-medium text-slate-800" title={p.title}>{p.title}</p>
                      <MediaLine m={p.media} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
        </>
      )}
    </>
  );
}
