"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import type { FeedbackRow, Paged, Product, Reactions, Store } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, REACTIONS, ReactionSummary, useLoad } from "@/components/ui";
import Pagination from "@/components/Pagination";

type Result = Paged<FeedbackRow> & { totals: Reactions };

export default function Feedback() {
  const params = useSearchParams();
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState(params.get("store") ?? "");
  const [productId, setProductId] = useState(params.get("product") ?? "");
  const [products, setProducts] = useState<Product[]>([]);
  const [target, setTarget] = useState("");
  const [reaction, setReaction] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!storeId && stores.data?.[0]) setStoreId(stores.data[0].id);
  }, [stores.data, storeId]);
  useEffect(() => {
    if (storeId) api<Product[]>(`/stores/${storeId}/products`).then(setProducts).catch(() => setProducts([]));
  }, [storeId]);
  useEffect(() => setPage(1), [storeId, productId, target, reaction]);
  useEffect(() => {
    if (!storeId) return;
    const q = new URLSearchParams({ storeId, page: String(page), pageSize: "20", target, ...(productId && { productId }), ...(reaction && { reaction }) });
    api<Result>(`/feedback?${q}`).then(setData).catch((e: Error) => setError(e.message));
  }, [storeId, productId, target, reaction, page]);

  if (!stores.data) return <PageSkeleton />;

  return (
    <>
      <PageHeader title="Shopper feedback" sub="Emoji reactions from the storefront chat, on replies and on how-to-wear videos and images." />
      <Alert msg={error || stores.error} />
      <div className="card mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label htmlFor="fs" className="label">Store</label>
          <select id="fs" className="input" value={storeId} onChange={(e) => { setStoreId(e.target.value); setProductId(""); }}>
            {stores.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="fp" className="label">Product</label>
          <select id="fp" className="input" value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">All products</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="ft" className="label">On</label>
          <select id="ft" className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Replies, videos and images</option>
            <option value="media">Videos and images</option>
            <option value="reply">Chat replies</option>
          </select>
        </div>
        <div>
          <label htmlFor="fr" className="label">Reaction</label>
          <select id="fr" className="input" value={reaction} onChange={(e) => setReaction(e.target.value)}>
            <option value="">Any</option>
            {REACTIONS.map(([k, e, l]) => <option key={k} value={k}>{e} {l}</option>)}
          </select>
        </div>
      </div>

      {!data ? (
        <PageSkeleton />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <p className="text-sm text-slate-600">{data.total} reactions</p>
            <ReactionSummary r={data.totals} />
          </div>
          {data.items.length === 0 ? (
            <p className="text-sm text-slate-600">No reactions yet. They appear here as shoppers use the chat.</p>
          ) : (
            <ul className="card divide-y divide-slate-200 p-0">
              {data.items.map((f) => {
                const r = REACTIONS.find(([k]) => k === f.reaction);
                return (
                  <li key={f.id} className="flex items-start gap-4 px-5 py-3">
                    <span className="text-2xl" title={r?.[2]} aria-label={r?.[2]}>{r?.[1]}</span>
                    <div className="min-w-0 flex-1">
                      {f.asset ? (
                        <>
                          <p className="text-sm font-medium">{f.asset.kind === "VIDEO" ? "Video" : "Image"}: {f.asset.title || f.asset.prompt}</p>
                          <p className="text-xs text-slate-500">{f.asset.product.title}</p>
                        </>
                      ) : f.message ? (
                        <>
                          <p className="line-clamp-2 text-sm">{f.message.content}</p>
                          <Link className="text-xs text-slate-500 underline" href={`/conversations?open=${f.message.conversationId}`}>Open conversation</Link>
                        </>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-xs text-slate-500">{new Date(f.updatedAt).toLocaleString()}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}
