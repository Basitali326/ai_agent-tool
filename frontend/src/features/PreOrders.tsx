"use client";
import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { Paged, PreOrder, Store } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import Pagination from "@/components/Pagination";

type Status = PreOrder["status"];
type Result = Paged<PreOrder> & { counts: Partial<Record<Status, number>> };

const TABS: [Status | "", string][] = [["REQUESTED", "New"], ["CONFIRMED", "Confirmed"], ["ORDERED", "Shopify order made"], ["DONE", "Done"], ["CANCELLED", "Cancelled"], ["DRAFT", "Not sent yet"], ["", "All"]];
const LABEL = Object.fromEntries(TABS) as Record<Status, string>;
const TONE: Record<Status, string> = {
  DRAFT: "bg-amber-100 text-amber-800",
  REQUESTED: "bg-sky-100 text-sky-800",
  CONFIRMED: "bg-rose-100 text-rose-800",
  ORDERED: "bg-violet-100 text-violet-800",
  DONE: "bg-emerald-100 text-emerald-800",
  CANCELLED: "bg-slate-200 text-slate-700",
};

export default function PreOrders() {
  const can = useCan();
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [status, setStatus] = useState<Status | "">("REQUESTED");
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

  const save = async (id: string, json: { status?: Status; price?: string; shopifyOrder?: string }) => {
    setError("");
    try {
      await api(`/preorders/${id}`, { method: "PATCH", json });
      load();
      window.dispatchEvent(new Event("preorders-changed"));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const setTo = (id: string, status: Status) => save(id, { status });
  const shop = stores.data?.find((s) => s.id === storeId)?.shopDomain.replace(".myshopify.com", "");

  if (!stores.data) return <PageSkeleton />;

  return (
    <>
      <PageHeader title="Pre-orders" sub="Requests from the product page and from Noor. Confirm each one by WhatsApp or email, then create the order in Shopify." />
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
        <p className="text-sm text-slate-600">Nothing here yet. Pre-orders appear when a shopper sends one from a product page or through Noor.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.items.map((p) => (
            <article key={p.id} className="card space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">{p.number} · {p.source === "WEB" ? "Product page" : "Noor"} · {new Date(p.confirmedAt ?? p.createdAt).toLocaleString()}</p>
                  <h3 className="text-lg font-semibold">{p.productTitle}{p.quantity > 1 && ` × ${p.quantity}`}</h3>
                  {p.forWhom && <p className="text-sm text-slate-600">For {p.forWhom}</p>}
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${TONE[p.status]}`}>{LABEL[p.status]}</span>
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
                {p.email && <><dt className="text-slate-500">Email</dt><dd className="break-all">{p.email}</dd></>}
                {p.shopifyOrder && <><dt className="text-slate-500">Shopify order</dt><dd>{p.shopifyOrder}</dd></>}
                <dt className="text-slate-500">Deliver to</dt><dd>{p.area}</dd>
                {p.notes && <><dt className="text-slate-500">Notes</dt><dd>{p.notes}</dd></>}
              </dl>
              {can("preorders.edit") && p.status === "REQUESTED" && <Message key={p.id} p={p} onPrice={(price) => save(p.id, { price })} />}
              {can("preorders.edit") && p.status === "CONFIRMED" && <ShopifyStep shop={shop} onSave={(n) => save(p.id, { status: "ORDERED", shopifyOrder: n })} />}
              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                {p.conversationId && <Link className="btn-ghost" href={`/conversations?open=${p.conversationId}`}>Open chat</Link>}
                {can("preorders.edit") && (
                <>
                {p.status === "REQUESTED" && (
                  <button className="btn-primary" onClick={() => setTo(p.id, "CONFIRMED")}>Customer agreed: confirm</button>
                )}
                {p.status === "ORDERED" && <button className="btn-primary" onClick={() => setTo(p.id, "DONE")}>Mark done</button>}
                {(p.status === "CONFIRMED" || p.status === "DRAFT" || p.status === "REQUESTED") && (
                  <button className="btn-ghost" onClick={() => setTo(p.id, "CANCELLED")}>Cancel</button>
                )}
                {p.status === "CANCELLED" && <button className="btn-ghost" onClick={() => setTo(p.id, "REQUESTED")}>Restore</button>}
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

/** The message the team sends the shopper, in the shopper's language. */
function messageFor(p: PreOrder, price: string) {
  const piece = p.productTitle + (p.quantity > 1 ? ` × ${p.quantity}` : "");
  return p.language === "ar"
    ? [
        `مرحباً ${p.customerName}، معك فريق قيافة. شكراً لطلبك المسبق ${p.number}.`,
        "",
        `القطعة: ${piece}`,
        p.size ? `المقاس: ${p.size}` : null,
        price ? `السعر: ${price}` : null,
        `التوصيل إلى: ${p.area}`,
        "",
        "هل التفاصيل صحيحة؟ يرجى الرد بالموافقة لنؤكد طلبك.",
      ].filter((l) => l !== null).join("\n")
    : [
        `Hello ${p.customerName}, this is the Qiyafa team. Thank you for your pre-order ${p.number}.`,
        "",
        `Piece: ${piece}`,
        p.size ? `Size: ${p.size}` : null,
        price ? `Price: ${price}` : null,
        `Deliver to: ${p.area}`,
        "",
        "Is everything correct? Please reply to agree, and we will confirm your order.",
      ].filter((l) => l !== null).join("\n");
}

/** Price and a ready message; WhatsApp and email open with it filled in, the team presses send there. */
function Message({ p, onPrice }: { p: PreOrder; onPrice: (price: string) => void }) {
  const id = useId();
  const saved = p.priceKnown ? p.price : "";
  const [price, setPrice] = useState(saved);
  const [edited, setEdited] = useState<string | null>(null);
  const text = edited ?? messageFor(p, price);
  const keep = () => price.trim() !== saved && onPrice(price.trim());
  const subject = p.language === "ar" ? `طلبك المسبق من قيافة ${p.number}` : `Your Qiyafa pre-order ${p.number}`;
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      <label className="block text-xs font-semibold text-slate-600" htmlFor={`${id}-price`}>Price to offer</label>
      <input id={`${id}-price`} className="input" maxLength={60} placeholder="AED 850" value={price} onChange={(e) => setPrice(e.target.value)} onBlur={keep} />
      <label className="block text-xs font-semibold text-slate-600" htmlFor={`${id}-text`}>Message to the customer</label>
      <textarea id={`${id}-text`} className="input min-h-44" dir="auto" value={text} onChange={(e) => setEdited(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <a className="btn-primary" target="_blank" rel="noreferrer" href={`https://wa.me/${p.phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`}>Open WhatsApp</a>
        {p.email && <a className="btn-ghost" href={`mailto:${encodeURIComponent(p.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`}>Open email</a>}
      </div>
    </div>
  );
}

/** The team makes the order in Shopify by hand, then records its number here. */
function ShopifyStep({ shop, onSave }: { shop?: string; onSave: (n: string) => void }) {
  const id = useId();
  const [n, setN] = useState("");
  return (
    <form className="space-y-2 rounded-xl bg-slate-50 p-3" onSubmit={(e) => { e.preventDefault(); if (n.trim()) onSave(n.trim()); }}>
      {shop && <a className="text-sm underline" target="_blank" rel="noreferrer" href={`https://admin.shopify.com/store/${shop}/draft_orders/new`}>Create the order in Shopify</a>}
      <label className="block text-xs font-semibold text-slate-600" htmlFor={id}>Shopify order number</label>
      <div className="flex gap-2">
        <input id={id} className="input" required maxLength={30} placeholder="#1001" value={n} onChange={(e) => setN(e.target.value)} />
        <button className="btn-primary shrink-0">Save</button>
      </div>
    </form>
  );
}
