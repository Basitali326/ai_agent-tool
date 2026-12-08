"use client";
import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import type { Asset } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import AssetGrid from "@/components/AssetGrid";

const TABS = [
  ["PENDING", "Awaiting approval"],
  ["APPROVED", "Published"],
  ["REJECTED", "Rejected"],
] as const;

export default function Approvals() {
  const [tab, setTab] = useState<string>("PENDING");
  const { data, error, reload } = useLoad(useCallback(() => api<Asset[]>(`/assets?status=${tab}&take=60`), [tab]));
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ text: "", ok: false });

  async function act(a: Asset, action: "approve" | "reject" | "unpublish") {
    if (action === "unpublish" && !confirm("Remove this media from the Shopify product?")) return;
    setBusy(a.id);
    setMsg({ text: "", ok: false });
    try {
      await api(`/assets/${a.id}/${action}`, { method: "POST" });
      setMsg({ text: action === "approve" ? "Published to Shopify." : action === "reject" ? "Rejected." : "Removed from Shopify.", ok: true });
      await reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <PageHeader title="Approvals" sub="Approved images and videos are added to the product in Shopify and appear on the website." />
      <div role="tablist" className="mb-4 flex gap-2">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "btn-primary" : "btn-ghost"} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      <Alert msg={msg.text || error} tone={msg.ok ? "ok" : "error"} />
      {!data ? (
        <PageSkeleton />
      ) : (
        <AssetGrid
          assets={data}
          actions={(a) => (
            <div className="flex gap-2">
              {a.status === "PENDING" && (
                <>
                  <button className="btn-primary flex-1" disabled={busy === a.id} onClick={() => act(a, "approve")}>{busy === a.id ? "Publishing…" : "Approve"}</button>
                  <button className="btn-ghost" disabled={busy === a.id} onClick={() => act(a, "reject")}>Reject</button>
                </>
              )}
              {a.status === "REJECTED" && <button className="btn-ghost flex-1" disabled={busy === a.id} onClick={() => act(a, "approve")}>Approve anyway</button>}
              {a.status === "APPROVED" && <button className="btn-danger flex-1" disabled={busy === a.id} onClick={() => act(a, "unpublish")}>Unpublish</button>}
            </div>
          )}
        />
      )}
    </>
  );
}
