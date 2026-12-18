"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { Paged, PreOrder, Store } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import Pagination from "@/components/Pagination";

type Status = PreOrder["status"];
type Result = Paged<PreOrder> & { counts: Partial<Record<Status, number>> };

const TABS: [Status | "", string][] = [["CONFIRMED", "To make"], ["REQUESTED", "Price requests"], ["DRAFT", "Waiting for confirm"], ["DONE", "Done"], ["CANCELLED", "Cancelled"], ["", "All"]];
const TONE: Record<Status, string> = {
  DRAFT: "bg-amber-100 text-amber-800",
  REQUESTED: "bg-sky-100 text-sky-800",
  CONFIRMED: "bg-rose-100 text-rose-800",
  DONE: "bg-emerald-100 text-emerald-800",
  CANCELLED: "bg-slate-200 text-slate-700",
};

export default function PreOrders() {
  const can = useCan();
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [status, setStatus] = useState<Status | "">("CONFIRMED");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!storeId && stores.data?.[0]) setStoreId(stores.data[0].id);
  }, [stores.data, storeId]);
  useEffect(() => setPage(1), [storeId, status]);
  const load = useCallback(() => {
    if (!storeId) return;
    const q = new URLSearchParams({ storeId, status, page: String(page), pageSize: "20" });
    api<Result>(`/preorders?${q}`).then(setData).catch((e: Error) => setError(e.message));
  }, [storeId, status, page]);
  useEffect(load, [load]);

  const setTo = (id: string, s: Status) =>
    api(`/preorders/${id}`, { method: "PATCH", json: { status: s } }).then(load).catch((e: Error) => setError(e.message));

  if (!stores.data) return <PageSkeleton />;

  return (
    <>
      <PageHeader title="Pre-orders" sub="Made-to-order requests Noor prepared in the chat. The shopper confirms, then your team calls them on WhatsApp." />
      <Alert msg={error || stores.error} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {stores.data.length > 1 && (
          <select aria-label="Store" className="input w-auto" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            {stores.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        {TABS.map(([k, label]) => (
          <button
            key={label}
            onClick={() => setStatus(k)}
            aria-pressed={status === k}
            className={`min-h-10 rounded-full px-4 text-sm ${status === k ? "bg-side text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}
          >
            {label}
            {k && data?.counts[k] ? <span className="ml-1.5 opacity-70">{data.counts[k]}</span> : null}
          </button>
        ))}
      </div>

      {!data ? (
        <PageSkeleton />
      ) : data.items.length === 0 ? (
        <p className="text-sm text-slate-600">Nothing here yet. Pre-orders appear when a shopper orders through Noor.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.items.map((p) => (
            <article key={p.id} className="card space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">{p.number} · {new Date(p.confirmedAt ?? p.createdAt).toLocaleString()}</p>
                  <h3 className="text-lg font-semibold">{p.productTitle}</h3>
                  {p.forWhom && <p className="text-sm text-slate-600">For {p.forWhom}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[p.status]}`}>{p.status.toLowerCase()}</span>
              </div>
              {!!p.changes.length && (
                <div>
                  <p className="text-xs font-semibold text-slate-500">Changes for them</p>
                  <ul className="mt-1 space-y-0.5 text-sm">{p.changes.map((c) => <li key={c}>✂ {c}</li>)}</ul>
                </div>
              )}
              {!!p.needs.length && (
                <div className="flex flex-wrap gap-1.5">
                  {p.needs.map((n) => <span key={n} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs">{n}</span>)}
                </div>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                {p.size && <><dt className="text-slate-500">Size</dt><dd>{p.size}</dd></>}
                <dt className="text-slate-500">Price</dt><dd>{p.price}</dd>
                <dt className="text-slate-500">Customer</dt><dd>{p.customerName}</dd>
                <dt className="text-slate-500">Mobile</dt>
                <dd><a className="underline" href={`https://wa.me/${p.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">{p.phone}</a></dd>
                <dt className="text-slate-500">Deliver to</dt><dd>{p.area}</dd>
                {p.notes && <><dt className="text-slate-500">Notes</dt><dd>{p.notes}</dd></>}
              </dl>
              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <Link className="btn-ghost" href={`/conversations?open=${p.conversationId}`}>Open chat</Link>
                {can("preorders.edit") && (
                <>
                {p.status === "REQUESTED" && (
                  <button className="btn-primary" onClick={() => setTo(p.id, "CONFIRMED")}>Price agreed: to make</button>
                )}
                {p.status === "CONFIRMED" && <button className="btn-primary" onClick={() => setTo(p.id, "DONE")}>Mark done</button>}
                {(p.status === "CONFIRMED" || p.status === "DRAFT" || p.status === "REQUESTED") && (
                  <button className="btn-ghost" onClick={() => setTo(p.id, "CANCELLED")}>Cancel</button>
                )}
                {p.status === "CANCELLED" && <button className="btn-ghost" onClick={() => setTo(p.id, "CONFIRMED")}>Restore</button>}
                </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </>
  );
}
