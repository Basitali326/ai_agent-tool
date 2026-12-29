"use client";
import { useCallback, useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { ContentProduct, ContentProducts, ContentShow, MediaCounts, Store } from "@/lib/types";
import { Alert, useDebounced, useLoad } from "@/components/ui";
import Pagination from "@/components/Pagination";

const PAGE_SIZE = 24;
const TABS: [ContentShow, string][] = [
  ["all", "All"],
  ["needs", "Needs Media"],
  ["waiting", "Waiting Approval"],
  ["approved", "Approved"],
];
type View = "grid" | "list";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-4";
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const small = `inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition ${focus}`;
const primary = `${small} bg-brand text-white hover:brightness-90`;
const secondary = `${small} border border-(--color-line) bg-white text-slate-700 hover:bg-slate-50`;

/** "2:56 AM" today, "28 Dec, 2:56 AM" before that. */
function syncedAt(iso: string) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${time}`;
}

/** Shopify's image CDN resizes on request, so small thumbnails don't load the full photo. */
const thumb = (url: string, width: number) => (url.includes("cdn.shopify.com") ? `${url}${url.includes("?") ? "&" : "?"}width=${width}` : url);

const making = (m: MediaCounts) => (m.GENERATING ?? 0) + (m.QUEUED ?? 0);
const hasMedia = (m: MediaCounts) => !!(m.APPROVED || m.PENDING || making(m));

/** `stacked` keeps them in the photo's corner, off the model's face. */
function Pills({ m, stacked }: { m: MediaCounts; stacked?: boolean }) {
  const pill = "rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4";
  return (
    <span className={`flex gap-1 ${stacked ? "flex-col items-start" : "flex-wrap"}`}>
      {!!m.APPROVED && <span className={`${pill} bg-emerald-100 text-emerald-800`}>{m.APPROVED} approved</span>}
      {!!m.PENDING && <span className={`${pill} bg-amber-100 text-amber-900`}>{m.PENDING} waiting</span>}
      {!!making(m) && <span className={`${pill} bg-sky-100 text-sky-800`}>{making(m)} making</span>}
      {!hasMedia(m) && <span className={`${pill} bg-slate-200 text-slate-700`}>No media</span>}
    </span>
  );
}

function Progress({ live, total }: { live: number; total: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={live} aria-valuemin={0} aria-valuemax={total} aria-label="Needs with media shoppers can see">
        <div className="h-full rounded-full bg-brand" style={{ width: `${total ? Math.min(100, (live / total) * 100) : 0}%` }} />
      </div>
      <p className="shrink-0 text-[11px] leading-4 tabular-nums text-slate-500">{live} / {total} Live</p>
    </div>
  );
}

function Photo({ p, width, className }: { p: ContentProduct; width: number; className: string }) {
  return p.imageUrl ? (
    <img src={thumb(p.imageUrl, width)} alt="" loading="lazy" className={`${className} object-cover object-top`} />
  ) : (
    <span className={`${className} grid place-items-center text-[11px] text-slate-400`}>No photo</span>
  );
}

type RowProps = { p: ContentProduct; storeId: string; needsTotal: number; canGenerate: boolean; canUpload: boolean };
const needsHref = (p: ContentProduct, storeId: string) => `/content/${encodeURIComponent(p.handle)}?store=${storeId}`;
const studioHref = (p: ContentProduct, storeId: string, tab: "ai" | "upload") => `/images?${new URLSearchParams({ store: storeId, product: p.id, tab })}`;

function ProductCard({ p, storeId, needsTotal, canGenerate, canUpload }: RowProps) {
  const open = needsHref(p, storeId);
  const started = hasMedia(p.media) || (!canGenerate && !canUpload);
  return (
    <li className="flex flex-col overflow-hidden rounded-xl border border-(--color-line) bg-white transition hover:shadow-md">
      <Link href={open} tabIndex={-1} aria-hidden="true" className="relative block h-[180px] bg-slate-100">
        <Photo p={p} width={600} className="h-full w-full" />
        <span className="absolute left-2 top-2"><Pills m={p.media} stacked /></span>
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <Link href={open} title={p.title} className={`truncate rounded text-sm font-semibold leading-5 text-slate-900 hover:text-brand ${focus}`}>{p.title}</Link>
        <Progress live={p.needsLive} total={needsTotal} />
        <div className="flex gap-1.5 *:px-1.5 *:text-[11px]">
          {started ? (
            <>
              <Link href={open} className={`${primary} flex-1`}>Open Needs</Link>
              {canGenerate && <Link href={studioHref(p, storeId, "ai")} className={secondary}><span aria-hidden="true">✦</span> Generate</Link>}
            </>
          ) : (
            <>
              {canGenerate && <Link href={studioHref(p, storeId, "ai")} className={`${primary} flex-1`}><span aria-hidden="true">✦</span> Generate Image</Link>}
              {canUpload && <Link href={studioHref(p, storeId, "upload")} className={`${secondary} ${canGenerate ? "" : "flex-1"}`}><span aria-hidden="true">↑</span> Upload</Link>}
            </>
          )}
        </div>
      </div>
    </li>
  );
}

function ProductTable({ items, ...rest }: Omit<RowProps, "p"> & { items: ContentProduct[] }) {
  const { storeId, needsTotal, canGenerate } = rest;
  return (
    <div className="overflow-hidden rounded-xl border border-(--color-line) bg-white">
      <table className="w-full table-fixed text-left text-sm">
        <thead className="border-b border-(--color-line) text-xs text-slate-500">
          <tr>
            <th scope="col" className="px-3 py-2.5 font-medium">Product</th>
            <th scope="col" className="hidden w-52 px-3 py-2.5 font-medium md:table-cell">Status</th>
            <th scope="col" className="hidden w-56 px-3 py-2.5 font-medium lg:table-cell">Progress</th>
            {canGenerate && <th scope="col" className="w-32 px-3 py-2.5"><span className="sr-only">Actions</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-(--color-line)">
          {items.map((p) => (
            <tr key={p.id} className="hover:bg-slate-50">
              <td className="px-3 py-2">
                <div className="flex items-center gap-3">
                  <Photo p={p} width={120} className="h-11 w-11 shrink-0 rounded-lg bg-slate-100" />
                  <div className="min-w-0">
                    <Link href={needsHref(p, storeId)} title={p.title} className={`block truncate rounded font-semibold text-slate-900 hover:text-brand ${focus}`}>{p.title}</Link>
                    <div className="mt-1 md:hidden"><Pills m={p.media} /></div>
                  </div>
                </div>
              </td>
              <td className="hidden px-3 py-2 md:table-cell"><Pills m={p.media} /></td>
              <td className="hidden px-3 py-2 lg:table-cell"><Progress live={p.needsLive} total={needsTotal} /></td>
              {canGenerate && (
                <td className="px-3 py-2 text-right">
                  <Link href={studioHref(p, storeId, "ai")} aria-label={`Generate for ${p.title}`} className={secondary}><span aria-hidden="true">✦</span> Generate</Link>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Content home: the store's synced products with their media status. A product opens its own page. */
export default function Content() {
  const can = useCan();
  const qc = useQueryClient();
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [show, setShow] = useState<ContentShow>("all");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<View>("grid");
  const [syncing, setSyncing] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: false });

  useEffect(() => {
    if (!storeId && stores.data?.[0]) setStoreId(stores.data[0].id);
  }, [stores.data, storeId]);
  useEffect(() => setPage(1), [storeId, q, show]);
  useEffect(() => {
    if (localStorage.getItem("content-view") === "list") setView("list");
  }, []);

  const params = new URLSearchParams({ storeId, show, page: String(page), pageSize: String(PAGE_SIZE) });
  if (q) params.set("q", q);
  const list = useQuery({
    queryKey: ["content-products", params.toString()],
    queryFn: () => api<ContentProducts>(`/content/products?${params}`),
    enabled: !!storeId,
    placeholderData: keepPreviousData,
  });
  const data = list.data;
  const store = stores.data?.find((s) => s.id === storeId);

  function changeView(v: View) {
    setView(v);
    localStorage.setItem("content-view", v);
  }

  async function sync() {
    setSyncing(true);
    setMsg({ text: "", ok: false });
    try {
      const { synced } = await api<{ synced: number }>(`/stores/${storeId}/sync`, { method: "POST" });
      await Promise.all([stores.reload(), qc.invalidateQueries({ queryKey: ["content-products"] })]);
      setMsg({ text: `Synced ${synced} products from Shopify.`, ok: true });
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setSyncing(false);
    }
  }

  const row = { storeId, needsTotal: data?.needsTotal ?? 0, canGenerate: can("media.generate"), canUpload: can("media.upload") };

  return (
    <div className="content-library md:-mt-3">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
        {can("stores.view") && <Link href="/stores" className={secondary}><span aria-hidden="true">←</span> Back to Stores</Link>}
        <nav aria-label="Breadcrumb">
          <ol className="flex items-center gap-1.5 text-slate-500">
            <li>Content</li>
            <li aria-hidden="true">›</li>
            <li>{store?.name ?? "…"}</li>
            <li aria-hidden="true">›</li>
            <li aria-current="page" className="font-medium text-slate-900">Products</li>
          </ol>
        </nav>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold leading-8">Content Library</h1>
          <p className="text-sm text-slate-500">Select a product to generate AI images/videos or review approvals.</p>
        </div>
        {store && (
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">{store.lastSyncAt ? `Synced ${syncedAt(store.lastSyncAt)}` : "Not synced yet"}</span>
            {can("stores.edit") && (
              <button type="button" className={`${secondary} disabled:opacity-60`} disabled={syncing} onClick={sync}>
                <span aria-hidden="true" className={syncing ? "animate-spin motion-reduce:animate-none" : ""}>↻</span> {syncing ? "Syncing…" : "Sync Shopify"}
              </button>
            )}
          </div>
        )}
      </div>

      <Alert msg={list.error?.message || stores.error} />
      <Alert msg={msg.text} tone={msg.ok ? "ok" : "error"} />

      {stores.data?.length === 0 ? (
        <div className="card text-sm text-slate-600">Add a store on the <Link className="underline" href="/stores">Stores</Link> page first.</div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-(--color-line) bg-white px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand text-sm font-semibold text-white">{store?.name.charAt(0) ?? "…"}</span>
              {stores.data && stores.data.length > 1 ? (
                <select aria-label="Store" className="input w-auto py-1 font-semibold" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                  {stores.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              ) : (
                <span className="text-sm font-semibold">{store?.name ?? "Loading…"}</span>
              )}
              {store && <span className="truncate rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{store.shopDomain} • {store._count.products} products</span>}
            </div>
            <div role="group" aria-label="Filter products" className="flex max-w-full gap-0.5 overflow-x-auto">
              {TABS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={show === k}
                  onClick={() => setShow(k)}
                  className={`h-8 shrink-0 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${show === k ? "bg-brand/10 text-brand" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  {label} <span className="tabular-nums">({data?.counts?.[k] ?? "…"})</span>
                </button>
              ))}
            </div>
            <div className="flex min-w-48 flex-1 items-center justify-end gap-2">
              <input type="search" aria-label="Search products" className="h-8 w-full min-w-0 rounded-lg border border-(--color-line) px-2.5 text-xs outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 xl:max-w-48" placeholder="Search products..." value={search} onChange={(e) => setSearch(e.target.value)} />
              <div role="group" aria-label="View" className="flex shrink-0 rounded-lg border border-(--color-line) p-0.5">
                {(
                  [
                    ["grid", "Grid view", "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"],
                    ["list", "List view", "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"],
                  ] as const
                ).map(([v, label, d]) => (
                  <button key={v} type="button" aria-label={label} title={label} aria-pressed={view === v} onClick={() => changeView(v)} className={`grid h-7 w-7 place-items-center rounded-md ${focus} ${view === v ? "bg-brand/10 text-brand" : "text-slate-500 hover:text-slate-900"}`}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 fill-none stroke-current" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!data ? (
            !list.error && !stores.error && <div className={GRID}>{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-[290px]" />)}</div>
          ) : data.items.length === 0 ? (
            <div className="card text-center text-sm text-slate-500">
              {q ? `No products match "${q}".` : show !== "all" ? "No products in this tab right now." : "No products yet. Sync the store to bring them in."}
            </div>
          ) : view === "list" ? (
            <ProductTable items={data.items} {...row} />
          ) : (
            <ul className={GRID}>{data.items.map((p) => <ProductCard key={p.id} p={p} {...row} />)}</ul>
          )}
          {data && data.total > data.pageSize && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
        </>
      )}
    </div>
  );
}
