"use client";
// Review queue for every product: click an item to watch it, edit, note, approve or reject.
// Need media is approved for its need only; other media goes to the Shopify product as well.
import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { Asset, Paged } from "@/lib/types";
import { useAssetActions, useMakingPoll } from "@/lib/media";
import { Alert, PageHeader, PageSkeleton, ReactionSummary } from "@/components/ui";
import Pagination from "@/components/Pagination";
import MediaCard, { CardButton } from "@/components/media/MediaCard";

const MediaPopup = dynamic(() => import("@/components/media/MediaPopup"), { ssr: false });

const TABS = [
  ["PENDING", "Awaiting approval"],
  ["APPROVED", "Approved"],
  ["REJECTED", "Rejected"],
  ["QUEUED,GENERATING,FAILED", "Being made / failed"],
] as const;
const PAGE_SIZE = 24;

export default function Approvals() {
  const [tab, setTab] = useState<string>("PENDING");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const qc = useQueryClient();
  const canApprove = useCan()("media.approve");
  const q = new URLSearchParams({ status: tab, page: String(page), pageSize: String(PAGE_SIZE), ...(kind && { kind }) }).toString();
  const { data, error } = useQuery({
    queryKey: ["assets", q],
    queryFn: () => api<Paged<Asset>>(`/assets?${q}`),
    placeholderData: keepPreviousData,
  });
  const reload = useCallback(() => qc.invalidateQueries({ queryKey: ["assets"] }), [qc]);
  const act = useAssetActions(reload);
  const progress = useMakingPoll(data?.items ?? [], reload);
  const open = (id: string) => {
    act.clearMessage(); // the last item's result does not belong in this item's popup
    setOpenId(id);
  };
  const opened = openId ? data?.items.find((a) => a.id === openId) : null;

  return (
    <>
      <PageHeader title="Approvals" sub="Click an item to see its prompt and the result, then approve or reject it.">
        <select aria-label="Type" className="input w-40" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
          <option value="">Images and videos</option>
          <option value="VIDEO">Videos</option>
          <option value="IMAGE">Images</option>
        </select>
      </PageHeader>
      <div role="tablist" className="mb-4 flex flex-wrap gap-2">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "btn-primary" : "btn-ghost"} onClick={() => { setTab(k); setPage(1); }}>{label}</button>
        ))}
      </div>
      <Alert msg={act.message.text || error?.message || ""} tone={act.message.ok ? "ok" : "error"} />
      {!data ? (
        <PageSkeleton />
      ) : data.items.length === 0 ? (
        <p className="card text-sm text-slate-500">Nothing here.</p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
            {data.items.map((a) => (
              <li key={a.id} className="card space-y-1.5 p-2.5">
                <MediaCard a={a} progress={progress.get(a.id)?.progress} onOpen={(x) => open(x.id)} className="w-full">
                  {canApprove && a.status === "PENDING" && (
                    <>
                      <CardButton disabled={!!act.busy} onClick={() => act.approve(a)}>Approve</CardButton>
                      <CardButton disabled={!!act.busy} onClick={() => act.reject(a)}>Reject</CardButton>
                    </>
                  )}
                  <CardButton onClick={() => open(a.id)}>Open</CardButton>
                </MediaCard>
                <p className="truncate text-xs font-medium text-slate-800" title={a.product?.title}>{a.product?.title}</p>
                <p className="truncate text-xs text-slate-500">{a.need ? `Need: ${a.need.label}` : "Product gallery"}</p>
                {a.status === "APPROVED" && <ReactionSummary r={a.reactions} />}
              </li>
            ))}
          </ul>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
      {opened && <MediaPopup asset={opened} act={act} onClose={() => setOpenId(null)} />}
    </>
  );
}
