"use client";
// All pre-orders as a table, like Shopify's Orders page. A row opens the pre-order (features/PreOrder.tsx).
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Paged, PreOrder, Store } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useDebounced } from "@/components/ui";
import Pagination from "@/components/Pagination";

export type Status = PreOrder["status"];
type Result = Paged<PreOrder> & { counts: Partial<Record<Status, number>> };

const TABS: [Status | "", string][] = [["", "All"], ["REQUESTED", "New"], ["CONFIRMED", "Confirmed"], ["ORDERED", "Shopify order made"], ["DONE", "Done"], ["CANCELLED", "Cancelled"], ["DRAFT", "Not sent yet"]];
const LABEL = Object.fromEntries(TABS) as Record<Status, string>;
const TONE: Record<Status, string> = {
  DRAFT: "bg-amber-100 text-amber-800",
  REQUESTED: "bg-sky-100 text-sky-800",
  CONFIRMED: "bg-rose-100 text-rose-800",
  ORDERED: "bg-violet-100 text-violet-800",
  DONE: "bg-emerald-100 text-emerald-800",
  CANCELLED: "bg-slate-200 text-slate-700",
};
export const SOURCE: Record<PreOrder["source"], string> = { WEB: "Product page", CHAT: "Noor" };
export const when = (d: string) => new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" });
export const StatusPill = ({ status }: { status: Status }) => (
  <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[status]}`}>{LABEL[status]}</span>
);

export default function PreOrders() {
  const router = useRouter();
  const params = useSearchParams();
  // Kept in the address, so Back from a pre-order returns to the same list.
  const [status, setStatus] = useState<Status | "">(() => TABS.find(([k]) => k === params.get("status"))?.[0] ?? "");
  const [text, setText] = useState(params.get("q") ?? "");
  const [page, setPage] = useState(Math.max(1, Number(params.get("page")) || 1));
  const [storeId, setStoreId] = useState("");
  const search = useDebounced(text.trim());

  useEffect(() => {
    const u = new URLSearchParams({ ...(status && { status }), ...(search && { q: search }), ...(page > 1 && { page: String(page) }) });
    window.history.replaceState(null, "", u.size ? `?${u}` : window.location.pathname);
  }, [status, search, page]);

  const stores = useQuery({ queryKey: ["stores"], queryFn: () => api<Store[]>("/stores") });
  const store = storeId || stores.data?.[0]?.id;
  const { data, error, isFetching } = useQuery({
    queryKey: ["preorders", store, status, search, page],
    queryFn: () => api<Result>(`/preorders?${new URLSearchParams({ storeId: store!, status, q: search, page: String(page), pageSize: "25" })}`),
    enabled: !!store,
    placeholderData: keepPreviousData,
    refetchOnMount: "always",
  });
  const all = Object.values(data?.counts ?? {}).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader title="Pre-orders" sub="Requests from the product page and from Noor." />
      <Alert msg={error?.message ?? stores.error?.message ?? ""} />
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex gap-1 overflow-x-auto border-b border-slate-200 p-2" role="group" aria-label="Filter by status">
          {TABS.map(([k, label]) => {
            const n = k ? data?.counts[k] : all;
            return (
              <button
                key={label}
                onClick={() => { setStatus(k); setPage(1); }}
                aria-pressed={status === k}
                className={`min-h-9 whitespace-nowrap rounded-lg px-3 text-sm ${status === k ? "bg-slate-200/70 font-medium text-slate-900" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {label}{n ? <span className="ml-1.5 text-slate-500">{n}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2 border-b border-slate-200 p-3">
          <input
            type="search"
            aria-label="Search pre-orders"
            placeholder="Search by number, customer, mobile, email or product"
            className="input min-w-0 flex-1"
            maxLength={100}
            value={text}
            onChange={(e) => { setText(e.target.value); setPage(1); }}
          />
          {(stores.data?.length ?? 0) > 1 && (
            <select aria-label="Store" className="input w-auto" value={store} onChange={(e) => { setStoreId(e.target.value); setPage(1); }}>
              {stores.data!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
        </div>
        {!data ? (
          <div className="p-5"><PageSkeleton /></div>
        ) : data.items.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-600">{search ? `No pre-orders match "${search}".` : "No pre-orders here yet."}</p>
        ) : (
          <div className={`overflow-x-auto ${isFetching ? "opacity-70" : ""}`} aria-busy={isFetching}>
            <table className="w-full min-w-[60rem] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr>{["Pre-order", "Date", "Customer", "Product", "Price", "From", "Status", "Shopify order", ""].map((h, i) => <th key={i} scope="col" className="px-3 py-2.5 font-medium first:pl-5 last:pr-5">{h || <span className="sr-only">Open</span>}</th>)}</tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id} className="cursor-pointer border-t border-slate-100 align-top hover:bg-slate-50" onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) router.push(`/preorders/${p.id}`); }}>
                    <td className="whitespace-nowrap py-3 pl-5 pr-3 font-semibold">{p.number}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-600">{when(p.confirmedAt ?? p.createdAt)}</td>
                    <td className="px-3 py-3">{p.customerName}<span className="block whitespace-nowrap text-xs text-slate-500">{p.phone}</span></td>
                    <td className="px-3 py-3">{p.productTitle}{p.quantity > 1 && ` × ${p.quantity}`}{p.size && <span className="block text-xs text-slate-500">Size {p.size}</span>}</td>
                    <td className="px-3 py-3">{p.priceKnown ? p.price : <span className="text-slate-500">Not set</span>}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-slate-600">{SOURCE[p.source]}</td>
                    <td className="px-3 py-3"><StatusPill status={p.status} /></td>
                    <td className="whitespace-nowrap px-3 py-3">{p.shopifyOrder || <span className="text-slate-500">None</span>}</td>
                    <td className="py-2 pl-3 pr-5"><Link className="btn-ghost whitespace-nowrap px-3 py-1.5" href={`/preorders/${p.id}`} aria-label={`View ${p.number}`}>View</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </>
  );
}
