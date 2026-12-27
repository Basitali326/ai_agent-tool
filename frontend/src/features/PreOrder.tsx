"use client";
// One pre-order: what was asked for, the customer, and the next step for the team.
import { useId, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { PreOrder, PreOrderDetail } from "@/lib/types";
import { Alert, PageSkeleton } from "@/components/ui";
import { SOURCE, StatusPill, when, type Status } from "./PreOrders";

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><dt className="text-xs text-slate-500">{label}</dt><dd className="break-words text-sm">{children}</dd></div>
);

export default function PreOrderPage({ id }: { id: string }) {
  const can = useCan();
  const qc = useQueryClient();
  const { data: p, error: loadError } = useQuery({ queryKey: ["preorder", id], queryFn: () => api<PreOrderDetail>(`/preorders/${encodeURIComponent(id)}`) });
  const [error, setError] = useState("");

  const save = async (json: { status?: Status; price?: string; shopifyOrder?: string }) => {
    setError("");
    try {
      await api(`/preorders/${encodeURIComponent(id)}`, { method: "PATCH", json });
      await Promise.all([qc.invalidateQueries({ queryKey: ["preorder", id] }), qc.invalidateQueries({ queryKey: ["preorders"] })]);
      window.dispatchEvent(new Event("preorders-changed"));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const back = <Link href="/preorders" className="text-sm text-slate-600 underline">Back to pre-orders</Link>;
  if (loadError) return <>{back}<div className="mt-4"><Alert msg={loadError.message} /></div></>;
  if (!p) return <PageSkeleton />;
  const edit = can("preorders.edit");
  const shop = p.shopDomain.replace(".myshopify.com", "");

  return (
    <>
      {back}
      <div className="mb-6 mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{p.number}</h1>
        <StatusPill status={p.status} />
        <p className="w-full text-sm text-slate-500">{when(p.confirmedAt ?? p.createdAt)} from {SOURCE[p.source]}</p>
      </div>
      <Alert msg={error} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-4">
          <section className="card space-y-4" aria-label="Piece">
            <div className="flex gap-4">
              {p.product?.imageUrl && <img src={p.product.imageUrl} alt="" className="h-28 w-[5.6rem] rounded-lg bg-slate-100 object-cover" />}
              <div className="min-w-0">
                <h2 className="text-lg font-semibold">{p.productTitle}</h2>
                <p className="text-sm text-slate-600">Quantity {p.quantity}</p>
                {p.product && <a className="text-sm underline" target="_blank" rel="noreferrer" href={`https://${p.shopDomain}/products/${p.product.handle}`}>View on store</a>}
              </div>
            </div>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Row label="Size">{p.size || "Not given"}</Row>
              <Row label="Price">{p.priceKnown ? p.price : "Not set"}</Row>
              {p.forWhom && <Row label="For">{p.forWhom}</Row>}
              {!!p.needs.length && <Row label="Needs">{p.needs.join(", ")}</Row>}
              {!!p.changes.length && <Row label="Changes to make"><ul className="list-disc pl-4">{p.changes.map((c) => <li key={c}>{c}</li>)}</ul></Row>}
              {p.notes && <Row label="Notes">{p.notes}</Row>}
            </dl>
          </section>
          {edit && p.status === "REQUESTED" && <Message key={p.id} p={p} onPrice={(price) => save({ price })} />}
          {edit && p.status === "CONFIRMED" && <ShopifyStep shop={shop} onSave={(n) => save({ status: "ORDERED", shopifyOrder: n })} />}
          {edit && (
            <div className="flex flex-wrap gap-2">
              {p.status === "REQUESTED" && <button className="btn-primary" onClick={() => save({ status: "CONFIRMED" })}>Customer agreed: confirm</button>}
              {p.status === "ORDERED" && <button className="btn-primary" onClick={() => save({ status: "DONE" })}>Mark done</button>}
              {(p.status === "DRAFT" || p.status === "REQUESTED" || p.status === "CONFIRMED") && <button className="btn-ghost" onClick={() => save({ status: "CANCELLED" })}>Cancel pre-order</button>}
              {p.status === "CANCELLED" && <button className="btn-ghost" onClick={() => save({ status: "REQUESTED" })}>Restore</button>}
            </div>
          )}
        </div>
        <aside className="card" aria-label="Customer">
          <h2 className="mb-3 font-semibold">Customer</h2>
          <dl className="space-y-3">
            <Row label="Name">{p.customerName}</Row>
            <Row label="Mobile"><a className="underline" href={`https://wa.me/${p.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">{p.phone}</a></Row>
            <Row label="Email">{p.email ? <a className="underline" href={`mailto:${p.email}`}>{p.email}</a> : "Not given"}</Row>
            <Row label="Delivery address">{p.area}</Row>
            <Row label="Language">{p.language === "ar" ? "Arabic" : "English"}</Row>
            {p.shopifyOrder && <Row label="Shopify order">{p.shopifyOrder}</Row>}
          </dl>
          {p.conversationId && <Link className="btn-ghost mt-4 w-full" href={`/conversations?open=${p.conversationId}`}>Open chat</Link>}
        </aside>
      </div>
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
    <div className="card space-y-2">
      <h2 className="font-semibold">Confirm with the customer</h2>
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
    <form className="card space-y-2" onSubmit={(e) => { e.preventDefault(); if (n.trim()) onSave(n.trim()); }}>
      {shop && <a className="text-sm underline" target="_blank" rel="noreferrer" href={`https://admin.shopify.com/store/${shop}/draft_orders/new`}>Create the order in Shopify</a>}
      <label className="block text-xs font-semibold text-slate-600" htmlFor={id}>Shopify order number</label>
      <div className="flex gap-2">
        <input id={id} className="input" required maxLength={30} placeholder="#1001" value={n} onChange={(e) => setN(e.target.value)} />
        <button className="btn-primary shrink-0">Save</button>
      </div>
    </form>
  );
}
