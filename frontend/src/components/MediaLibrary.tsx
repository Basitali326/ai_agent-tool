"use client";
// The studios' paged list of images or videos for a product, with review actions and the popup.
// Items being made are polled until they finish. `refresh` bumps to reload after a new item.
import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { Asset, Paged } from "@/lib/types";
import { useAssetActions, useMakingPoll } from "@/lib/media";
import { Alert } from "./ui";
import Pagination from "./Pagination";
import MediaCard, { CardButton } from "./media/MediaCard";

const MediaPopup = dynamic(() => import("./media/MediaPopup"), { ssr: false });

const STATUSES = [
  ["", "All"],
  ["PENDING", "Awaiting approval"],
  ["APPROVED", "Approved"],
  ["REJECTED,FAILED", "Rejected / failed"],
] as const;

export default function MediaLibrary({ kind, storeId, productId, refresh }: { kind: "IMAGE" | "VIDEO"; storeId: string; productId?: string; refresh?: number }) {
  const [scope, setScope] = useState<"product" | "all">("product");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const qc = useQueryClient();
  const canApprove = useCan()("media.approve");
  useEffect(() => setPage(1), [scope, status, productId, storeId]);

  const p = new URLSearchParams({ kind, page: String(page), pageSize: "12" });
  if (storeId) p.set("storeId", storeId);
  if (scope === "product" && productId) p.set("productId", productId);
  if (status) p.set("status", status);
  const q = p.toString();
  const { data, error } = useQuery({ queryKey: ["assets", q], queryFn: () => api<Paged<Asset>>(`/assets?${q}`), placeholderData: keepPreviousData });

  const reload = useCallback(() => qc.invalidateQueries({ queryKey: ["assets"] }), [qc]);
  useEffect(() => {
    if (refresh) reload();
  }, [refresh, reload]);
  const act = useAssetActions(reload);
  const progress = useMakingPoll(data?.items ?? [], reload);
  const opened = openId ? data?.items.find((a) => a.id === openId) : null;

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
      <Alert msg={act.message.text || error?.message || ""} tone={act.message.ok ? "ok" : "error"} />
      {!data ? (
        <div className="skeleton h-48" />
      ) : data.items.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing here yet.</p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {data.items.map((a) => (
              <li key={a.id} className="card space-y-1 p-2.5">
                <MediaCard a={a} progress={progress.get(a.id)?.progress} onOpen={(x) => setOpenId(x.id)} className="w-full">
                  <CardButton onClick={() => setOpenId(a.id)}>Open</CardButton>
                  {canApprove && a.status === "PENDING" && <CardButton disabled={!!act.busy} onClick={() => act.approve(a)}>Approve</CardButton>}
                  {canApprove && a.status === "PENDING" && <CardButton disabled={!!act.busy} onClick={() => act.reject(a)}>Reject</CardButton>}
                </MediaCard>
                {a.title && <p className="truncate text-sm font-medium">{a.title}</p>}
                <p className="truncate text-xs text-slate-500">{a.product?.title}</p>
              </li>
            ))}
          </ul>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
      {opened && <MediaPopup asset={opened} act={act} onClose={() => setOpenId(null)} />}
    </section>
  );
}
