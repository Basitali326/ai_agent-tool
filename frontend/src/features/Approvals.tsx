"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Asset, Paged } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import AssetGrid from "@/components/AssetGrid";
import Pagination from "@/components/Pagination";
import { Actions } from "@/components/MediaLibrary";

const TABS = [
  ["PENDING", "Awaiting approval"],
  ["APPROVED", "Published"],
  ["REJECTED", "Rejected"],
] as const;

export default function Approvals() {
  const [tab, setTab] = useState<string>("PENDING");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [tab, kind]);
  const { data, error, reload } = useLoad(
    useCallback(() => {
      const q = new URLSearchParams({ status: tab, page: String(page), pageSize: "12", ...(kind && { kind }) });
      return api<Paged<Asset>>(`/assets?${q}`);
    }, [tab, kind, page]),
  );
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ text: "", ok: false });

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
      await reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <PageHeader title="Approvals" sub="Approved images and videos are added to the product in Shopify and appear in the storefront chat.">
        <select aria-label="Type" className="input w-40" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Images and videos</option>
          <option value="VIDEO">Videos</option>
          <option value="IMAGE">Images</option>
        </select>
      </PageHeader>
      <div role="tablist" className="mb-4 flex gap-2">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "btn-primary" : "btn-ghost"} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      <Alert msg={msg.text || error} tone={msg.ok ? "ok" : "error"} />
      {!data ? (
        <PageSkeleton />
      ) : (
        <>
          <AssetGrid assets={data.items} actions={(a) => <Actions a={a} busy={busy === a.id} act={act} />} />
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}
