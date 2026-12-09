"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Asset, Paged } from "@/lib/types";
import AssetGrid from "./AssetGrid";
import Pagination from "./Pagination";

const STATUSES = [
  ["", "All"],
  ["PENDING", "Awaiting approval"],
  ["APPROVED", "Published"],
  ["REJECTED,FAILED", "Rejected"],
] as const;

/**
 * Paged library of images or videos with approve / reject / rename / delete.
 * `refresh` bumps to reload after an upload or generation.
 */
export default function MediaLibrary({
  kind,
  storeId,
  productId,
  refresh,
  poll,
}: {
  kind: "IMAGE" | "VIDEO";
  storeId: string;
  productId?: string;
  refresh?: number;
  poll?: (assets: Asset[], update: (a: Asset) => void) => (() => void) | void;
}) {
  const [scope, setScope] = useState<"product" | "all">("product");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<Asset> | null>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ text: "", ok: false });

  const load = useCallback(async () => {
    const q = new URLSearchParams({ kind, page: String(page), pageSize: "12" });
    if (storeId) q.set("storeId", storeId);
    if (scope === "product" && productId) q.set("productId", productId);
    if (status) q.set("status", status);
    try {
      setData(await api<Paged<Asset>>(`/assets?${q}`));
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    }
  }, [kind, storeId, productId, scope, status, page]);

  useEffect(() => {
    load();
  }, [load, refresh]);
  useEffect(() => setPage(1), [scope, status, productId, storeId]);

  const update = useCallback((a: Asset) => setData((d) => d && { ...d, items: d.items.map((x) => (x.id === a.id ? { ...x, ...a } : x)) }), []);
  useEffect(() => (data && poll ? poll(data.items, update) : undefined), [data, poll, update]);

  async function act(a: Asset, action: "approve" | "reject" | "unpublish" | "delete" | "rename") {
    if (action === "unpublish" && !confirm("Remove this from the Shopify product and the chat?")) return;
    if (action === "delete" && !confirm("Delete this from the library? This can't be undone.")) return;
    let title: string | null = null;
    if (action === "rename") {
      title = prompt("Title shown on the chat card:", a.title);
      if (title === null) return;
    }
    setBusy(a.id);
    setMsg({ text: "", ok: false });
    try {
      if (action === "delete") await api(`/assets/${a.id}`, { method: "DELETE" });
      else if (action === "rename") await api(`/assets/${a.id}`, { method: "PATCH", json: { title } });
      else await api(`/assets/${a.id}/${action}`, { method: "POST" });
      setMsg({
        text: { approve: "Published to Shopify and the chat.", reject: "Rejected.", unpublish: "Removed from Shopify and the chat.", delete: "Deleted.", rename: "Title saved." }[action],
        ok: true,
      });
      await load();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setBusy("");
    }
  }

  return (
    <section aria-label="Library">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Library</h2>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Which products" className="input w-44" value={scope} onChange={(e) => setScope(e.target.value as "product" | "all")}>
            <option value="product">This product</option>
            <option value="all">All products</option>
          </select>
          <select aria-label="Status" className="input w-48" value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>
      {msg.text && (
        <p role={msg.ok ? "status" : "alert"} className={`mb-4 rounded-lg p-3 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{msg.text}</p>
      )}
      {!data ? (
        <div className="skeleton h-48" />
      ) : (
        <>
          <AssetGrid assets={data.items} actions={(a) => <Actions a={a} busy={busy === a.id} act={act} />} />
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </section>
  );
}

export function Actions({ a, busy, act }: { a: Asset; busy: boolean; act: (a: Asset, action: "approve" | "reject" | "unpublish" | "delete" | "rename") => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {a.status === "PENDING" && (
        <>
          <button className="btn-primary flex-1" disabled={busy} onClick={() => act(a, "approve")}>{busy ? "Working…" : "Approve"}</button>
          <button className="btn-ghost" disabled={busy} onClick={() => act(a, "reject")}>Reject</button>
        </>
      )}
      {a.status === "REJECTED" && <button className="btn-ghost flex-1" disabled={busy} onClick={() => act(a, "approve")}>Approve anyway</button>}
      {a.status === "APPROVED" && <button className="btn-danger flex-1" disabled={busy} onClick={() => act(a, "unpublish")}>Unpublish</button>}
      {a.status !== "GENERATING" && <button className="btn-ghost" disabled={busy} onClick={() => act(a, "rename")}>Rename</button>}
      {a.status !== "APPROVED" && a.status !== "GENERATING" && (
        <button className="btn-ghost text-red-700" disabled={busy} onClick={() => act(a, "delete")} aria-label="Delete">Delete</button>
      )}
    </div>
  );
}
