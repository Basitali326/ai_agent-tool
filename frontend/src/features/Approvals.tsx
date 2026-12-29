"use client";
// Review queue for every product: search, pick a status tab, then approve or reject on the card or
// open an item to see its prompt. Need media is approved for its need only; other media goes to the
// Shopify product as well. Same look as Content > Products (the `content-library` palette).
import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { Asset, MediaCounts, Paged } from "@/lib/types";
import { noun, useAssetActions, useMakingPoll, type AssetActions } from "@/lib/media";
import { Alert, ReactionSummary, useDebounced } from "@/components/ui";
import Pagination from "@/components/Pagination";
import { MediaThumb } from "@/components/media/MediaCard";
import StatusBadge from "@/components/media/StatusBadge";

const MediaPopup = dynamic(() => import("@/components/media/MediaPopup"), { ssr: false });

type Status = keyof MediaCounts;
type Filters = { productId: string; needId: string; kind: string; source: string };
const NO_FILTERS: Filters = { productId: "", needId: "", kind: "", source: "" };
const TABS: [Status[], string][] = [
  [["PENDING"], "Awaiting approval"],
  [["APPROVED"], "Approved"],
  [["REJECTED"], "Rejected"],
  [["QUEUED", "GENERATING", "FAILED"], "Being made / failed"],
];
const PAGE_SIZE = 24;

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-4";
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand";
const small = `inline-flex h-8 flex-1 items-center justify-center whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition disabled:opacity-50 ${focus}`;
const primary = `${small} bg-brand text-white hover:brightness-90`;
const secondary = `${small} border border-(--color-line) bg-white text-slate-700 hover:bg-slate-50`;
const field = "h-8 rounded-lg border border-(--color-line) bg-white px-2.5 text-xs outline-none focus:border-brand focus:ring-2 focus:ring-brand/20";

function ApprovalCard({ a, progress, canApprove, act, onOpen }: { a: Asset; progress?: number; canApprove: boolean; act: AssetActions; onOpen: () => void }) {
  const name = a.product?.title ?? `Untitled ${noun(a)}`;
  const what = a.need?.label ?? "Product gallery";
  return (
    <li className="flex flex-col overflow-hidden rounded-xl border border-(--color-line) bg-white transition hover:shadow-md">
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={onOpen} className="relative block h-[220px] w-full overflow-hidden bg-slate-100 [&_img]:object-top">
        <MediaThumb a={a} progress={progress} />
        <span className="absolute left-2 top-2"><StatusBadge s={a.status} /></span>
        {a.isMain && <span className="absolute right-2 top-2 rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-white">★ Main</span>}
      </button>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="min-w-0">
          <button type="button" onClick={onOpen} title={name} aria-label={`Open ${noun(a)}: ${name}, ${what}`} className={`block max-w-full truncate rounded text-left text-sm font-semibold leading-5 text-slate-900 hover:text-brand ${focus}`}>{name}</button>
          <p className="truncate text-xs text-slate-500" title={what}>{what}</p>
        </div>
        {a.status === "APPROVED" && <ReactionSummary r={a.reactions} />}
        <div className="mt-auto flex gap-1.5">
          {canApprove && a.status === "PENDING" ? (
            <>
              <button type="button" className={primary} disabled={!!act.busy} onClick={() => act.approve(a)}>Approve</button>
              <button type="button" className={secondary} disabled={!!act.busy} onClick={() => act.reject(a)}>Reject</button>
            </>
          ) : (
            <button type="button" className={secondary} onClick={onOpen}>Open</button>
          )}
        </div>
      </div>
    </li>
  );
}

function Filter({ label, all, value, onChange, options }: { label: string; all: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <select aria-label={label} className={`${field} w-full min-w-0 sm:w-auto sm:max-w-52 ${value ? "border-brand text-brand" : ""}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{all}</option>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );
}

export default function Approvals() {
  const [tab, setTab] = useState(0);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const qc = useQueryClient();
  const canApprove = useCan()("media.approve");
  useEffect(() => setPage(1), [tab, filters, q]);
  const options = useQuery({
    queryKey: ["assets", "filters"],
    queryFn: () => api<{ products: { id: string; title: string }[]; needs: { id: string; label: string }[] }>("/assets/filters"),
  }).data;
  const chosen = Object.entries(filters).filter(([, v]) => v);

  const params = new URLSearchParams({ status: TABS[tab][0].join(","), page: String(page), pageSize: String(PAGE_SIZE), ...Object.fromEntries(chosen), ...(q && { q }) }).toString();
  const { data, error } = useQuery({
    queryKey: ["assets", params],
    queryFn: () => api<Paged<Asset> & { counts?: MediaCounts }>(`/assets?${params}`),
    placeholderData: keepPreviousData,
  });
  // Approving the last item of the last page leaves that page empty: go to the new last page.
  useEffect(() => {
    if (data && !data.items.length && data.total && data.page > 1) setPage(Math.ceil(data.total / data.pageSize));
  }, [data]);

  const reload = useCallback(() => qc.invalidateQueries({ queryKey: ["assets"] }), [qc]);
  const act = useAssetActions(reload);
  const progress = useMakingPoll(data?.items ?? [], reload);
  const open = (id: string) => {
    act.clearMessage(); // the last item's result does not belong in this item's popup
    setOpenId(id);
  };
  const opened = openId ? data?.items.find((a) => a.id === openId) : null;
  const count = (s: Status[]) => (data?.counts ? s.reduce((n, k) => n + (data.counts?.[k] ?? 0), 0) : "…");

  return (
    <div className="content-library md:-mt-3">
      <div className="mb-3">
        <h1 className="text-2xl font-semibold leading-8">Approvals</h1>
        <p className="text-sm text-slate-500">Click an item to see its prompt and the result, then approve or reject it.</p>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-(--color-line) bg-white px-3 py-2">
        <div role="group" aria-label="Filter by status" className="flex max-w-full gap-0.5 overflow-x-auto">
          {TABS.map(([statuses, label], i) => (
            <button
              key={label}
              type="button"
              aria-pressed={tab === i}
              onClick={() => setTab(i)}
              className={`h-8 shrink-0 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${tab === i ? "bg-brand/10 text-brand" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {label} <span className="tabular-nums">({count(statuses)})</span>
            </button>
          ))}
        </div>
        <div className="flex min-w-48 flex-1 items-center justify-end">
          <input type="search" aria-label="Search approvals" maxLength={100} className={`${field} w-full min-w-0 xl:max-w-64`} placeholder="Search product, need or prompt..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div role="group" aria-label="Filters" className="grid w-full grid-cols-2 gap-2 border-t border-(--color-line) pt-2 sm:flex sm:flex-wrap sm:items-center">
          <Filter label="Product" all="All products" value={filters.productId} onChange={(productId) => setFilters({ ...filters, productId })} options={(options?.products ?? []).map((p) => [p.id, p.title])} />
          <Filter label="Need" all="All needs" value={filters.needId} onChange={(needId) => setFilters({ ...filters, needId })} options={[...(options?.needs ?? []).map((n): [string, string] => [n.id, n.label]), ["none", "Product gallery (no need)"]]} />
          <Filter label="Type" all="Images and videos" value={filters.kind} onChange={(kind) => setFilters({ ...filters, kind })} options={[["IMAGE", "Images"], ["VIDEO", "Videos"]]} />
          <Filter label="Made by" all="AI and uploaded" value={filters.source} onChange={(source) => setFilters({ ...filters, source })} options={[["AI", "Made with AI"], ["UPLOAD", "Uploaded"]]} />
          {(chosen.length > 0 || search) && (
            <button type="button" className={`h-8 rounded-lg px-2 text-xs font-medium text-brand hover:underline ${focus}`} onClick={() => { setFilters(NO_FILTERS); setSearch(""); }}>Clear all</button>
          )}
        </div>
      </div>

      <Alert msg={act.message.text || error?.message || ""} tone={act.message.ok ? "ok" : "error"} />
      {!data ? (
        !error && <div className={GRID}>{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-[330px]" />)}</div>
      ) : data.items.length === 0 ? (
        <div className="card text-center text-sm text-slate-500">{q || chosen.length ? "Nothing in this tab matches your search and filters." : "Nothing in this tab right now."}</div>
      ) : (
        <>
          <ul className={GRID}>
            {data.items.map((a) => (
              <ApprovalCard key={a.id} a={a} progress={progress.get(a.id)?.progress} canApprove={canApprove} act={act} onOpen={() => open(a.id)} />
            ))}
          </ul>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={(p) => { setPage(p); window.scrollTo({ top: 0 }); }} />
        </>
      )}
      {opened && <MediaPopup asset={opened} act={act} onClose={() => setOpenId(null)} />}
    </div>
  );
}
