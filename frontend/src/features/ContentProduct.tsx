"use client";
// A product's own Content page. The top shows how far the product is (needs covered, items
// waiting for review); below, every functional need is a small card with the image and video
// shoppers see for it. A card opens the need's edit screen (NeedStudio), where versions are made,
// compared and approved. Nothing is generated from this page directly.
import { useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Asset, ContentDetail, NeedMedia } from "@/lib/types";
import { uploadMode } from "@/lib/upload";
import { useCan } from "@/lib/useAuth";
import { isMaking, useAssetActions, useMakingPoll } from "@/lib/media";
import { filterNeeds, needCategories } from "@/lib/needs";
import { Alert, PageSkeleton } from "@/components/ui";
import Pagination, { usePaged } from "@/components/Pagination";
import MediaCard, { MediaThumb } from "@/components/media/MediaCard";

// The edit screen (with its player and forms) and the review popup load only when opened.
const NeedStudio = dynamic(() => import("@/components/media/NeedStudio"), { ssr: false });
const MediaPopup = dynamic(() => import("@/components/media/MediaPopup"), { ssr: false });

type Kind = "IMAGE" | "VIDEO";
type Show = "all" | "review" | "done" | "empty";
const NEEDS_PER_PAGE = 24;

const all = (n: NeedMedia) => [...n.images, ...n.videos];
const mainOf = (list: Asset[]) => list.find((a) => a.isMain);
const waiting = (n: NeedMedia) => all(n).filter((a) => a.status === "PENDING").length;
const isDone = (n: NeedMedia) => !!mainOf(n.images) || !!mainOf(n.videos);
const SHOW: Record<Show, (n: NeedMedia) => boolean> = {
  all: () => true,
  review: (n) => waiting(n) > 0 || all(n).some(isMaking),
  done: isDone,
  empty: (n) => all(n).length === 0,
};

/** One slot on a need card: what shoppers see, else the newest version, else an empty "+". */
function Slot({ list, kind, progress, onOpen }: { list: Asset[]; kind: Kind; progress: Map<string, Asset>; onOpen: () => void }) {
  const shown = mainOf(list) ?? list[0];
  const noun = kind === "VIDEO" ? "video" : "image";
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={shown ? `Open ${noun}s (${list.length})` : `Add an ${noun}`}
      className="group relative aspect-[4/5] overflow-hidden rounded-lg bg-slate-100 text-left focus-visible:outline-2 focus-visible:outline-brand"
    >
      {shown ? (
        <>
          <MediaThumb a={shown} progress={progress.get(shown.id)?.progress} />
          {!shown.isMain && (
            <span className="absolute inset-x-0 bottom-0 bg-amber-400/95 py-0.5 text-center text-[10px] font-semibold uppercase tracking-wide text-amber-950">
              {isMaking(shown) ? "Being made" : shown.status === "PENDING" ? "Needs review" : shown.status.toLowerCase()}
            </span>
          )}
          {list.length > 1 && <span className="absolute right-1.5 top-1.5 rounded-full bg-black/60 px-1.5 text-[10px] font-semibold text-white">{list.length}</span>}
        </>
      ) : (
        <span className="grid h-full place-items-center border-2 border-dashed border-slate-200 text-slate-400 transition group-hover:border-slate-400 group-hover:text-slate-600">
          <span className="text-center text-xs">
            <span className="block text-xl leading-none">+</span>
            {kind === "VIDEO" ? "Video" : "Image"}
          </span>
        </span>
      )}
    </button>
  );
}

function NeedCard({ need, progress, open }: { need: NeedMedia; progress: Map<string, Asset>; open: (n: NeedMedia, k: Kind) => void }) {
  const review = waiting(need);
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:border-slate-300 hover:shadow-sm">
      <div className="grid grid-cols-2 gap-2">
        <Slot list={need.images} kind="IMAGE" progress={progress} onOpen={() => open(need, "IMAGE")} />
        <Slot list={need.videos} kind="VIDEO" progress={progress} onOpen={() => open(need, "VIDEO")} />
      </div>
      <button type="button" onClick={() => open(need, need.images.length || !need.videos.length ? "IMAGE" : "VIDEO")} className="min-w-0 text-left">
        <p className="truncate font-medium text-slate-800" title={need.label}>{need.label}</p>
        <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
          <span className="truncate">{need.category || need.code}</span>
          {review > 0 && <span className="ml-auto shrink-0 rounded-full bg-amber-100 px-1.5 font-medium text-amber-800">{review} to review</span>}
          {!review && isDone(need) && <span className="ml-auto shrink-0 text-emerald-700">✓ Live</span>}
        </p>
      </button>
    </li>
  );
}

export default function ContentProduct() {
  const { handle } = useParams<{ handle: string }>();
  const storeId = useSearchParams().get("store") ?? "";
  const qc = useQueryClient();
  const key = useMemo(() => ["content", handle, storeId], [handle, storeId]);
  const { data, error } = useQuery({
    queryKey: key,
    queryFn: () => api<ContentDetail>(`/content/products/${encodeURIComponent(handle)}${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ""}`),
  });
  const canUpload = useCan()("media.upload");
  const { data: mode } = useQuery({ queryKey: ["upload-mode"], queryFn: uploadMode, staleTime: Infinity, enabled: canUpload });
  const reload = useCallback(() => qc.invalidateQueries({ queryKey: key }), [qc, key]);

  const [open, setOpen] = useState<{ needId: string; kind: Kind } | null>(null);
  const [popupId, setPopupId] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [category, setCategory] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [page, setPage] = useState(1);

  const items = useMemo(() => [...(data?.needs.flatMap(all) ?? []), ...(data?.other ?? [])], [data]);
  const progress = useMakingPoll(items, reload);
  const other = usePaged(data?.other ?? [], 24);

  if (!data) return error ? <Alert msg={error.message} /> : <PageSkeleton />;
  const { product } = data;
  const counts: Record<Show, number> = {
    all: data.needs.length,
    review: data.needs.filter(SHOW.review).length,
    done: data.needs.filter(SHOW.done).length,
    empty: data.needs.filter(SHOW.empty).length,
  };
  const toReview = items.filter((a) => a.status === "PENDING").length;
  const filtered = filterNeeds(data.needs, category, find).filter(SHOW[show]);
  const pages = Math.max(1, Math.ceil(filtered.length / NEEDS_PER_PAGE));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * NEEDS_PER_PAGE, current * NEEDS_PER_PAGE);
  const studioNeed = open ? data.needs.find((n) => n.id === open.needId) : undefined;
  const popupItem = popupId ? data.other.find((a) => a.id === popupId) : undefined;
  const pct = data.needs.length ? Math.round((counts.done / data.needs.length) * 100) : 0;
  const filterTo = (f: () => void) => {
    f();
    setPage(1);
  };

  return (
    <>
      <section className="card mb-6 grid gap-6 md:grid-cols-[auto_minmax(0,1fr)_16rem] md:items-center">
        <div className="h-28 w-24 overflow-hidden rounded-lg bg-slate-100">
          {product.imageUrl && <img src={product.imageUrl} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-semibold">{product.title}</h1>
          <p className="text-sm text-slate-500">
            {product.store.name} · {product.price && parseFloat(product.price) > 0 ? product.price : "Price on request"} · {product.status}
          </p>
          <p className="text-sm">
            <a className="text-brand underline" href={`https://${product.store.shopDomain}/products/${product.handle}`} target="_blank" rel="noreferrer">View on the store</a>
            <span className="text-slate-400"> · {data.libraryCount} file(s) in the Library</span>
          </p>
        </div>
        <div className="space-y-2 rounded-xl bg-slate-50 p-4">
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-medium">Needs live</p>
            <p className="text-sm tabular-nums text-slate-600">{counts.done} / {data.needs.length}</p>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Needs with media shoppers can see">
            <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-slate-500">{toReview ? `${toReview} version(s) waiting for your review` : "Nothing waiting for review"}</p>
        </div>
      </section>

      <section aria-labelledby="needs-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="needs-heading" className="text-lg font-semibold">Needs</h2>
            <p className="text-sm text-slate-500">Open a need to make, compare and approve its image and video versions. Shoppers see the approved ★ version.</p>
          </div>
        </div>

        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div role="tablist" aria-label="Show needs" className="flex flex-wrap rounded-lg bg-slate-100 p-1">
            {(
              [
                ["all", "All"],
                ["review", "To review"],
                ["done", "Live"],
                ["empty", "Empty"],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                role="tab"
                aria-selected={show === k}
                onClick={() => filterTo(() => setShow(k))}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${show === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
              >
                {l} <span className="tabular-nums text-slate-400">{counts[k]}</span>
              </button>
            ))}
          </div>
          <input type="search" aria-label="Search needs" className="input max-w-64" placeholder="Search: seated, grip, wudu…" value={find} onChange={(e) => filterTo(() => setFind(e.target.value))} />
          <select aria-label="Body function" className="input w-auto" value={category} onChange={(e) => filterTo(() => setCategory(e.target.value))}>
            <option value="">All body functions</option>
            {needCategories(data.needs).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>

        {data.needs.length === 0 ? (
          <p className="card text-sm text-slate-500">No needs yet. Add them on the <Link className="underline" href="/needs">Needs</Link> page.</p>
        ) : shown.length === 0 ? (
          <p className="card text-center text-sm text-slate-500">No needs match these filters.</p>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
              {shown.map((n) => <NeedCard key={n.id} need={n} progress={progress} open={(need, kind) => setOpen({ needId: need.id, kind })} />)}
            </ul>
            <Pagination page={current} pageSize={NEEDS_PER_PAGE} total={filtered.length} onPage={(p) => { setPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
          </>
        )}
      </section>

      {data.other.length > 0 && (
        <section className="card mt-8">
          <h2 className="mb-1 text-lg font-semibold">Other media for this product</h2>
          <p className="mb-4 text-sm text-slate-500">Made in the studios without a need. Approved ones show in the chat. They are not added to the Shopify product.</p>
          <div className="flex flex-wrap gap-3">
            {other.shown.map((a) => <MediaCard key={a.id} a={a} progress={progress.get(a.id)?.progress} onOpen={(x) => setPopupId(x.id)} className="w-28" />)}
          </div>
          <Pagination {...other.pager} />
        </section>
      )}

      {studioNeed && open && (
        <NeedStudio
          key={studioNeed.id}
          need={studioNeed}
          product={{ id: product.id, storeId: product.storeId, title: product.title, imageUrl: product.imageUrl }}
          perNeed={data.perNeed}
          initialKind={open.kind}
          uploadMode={mode}
          progress={progress}
          onChanged={reload}
          onClose={() => setOpen(null)}
        />
      )}
      {popupItem && <OtherPopup asset={{ ...popupItem, product: { title: product.title, handle: product.handle } }} onChanged={reload} onClose={() => setPopupId(null)} />}
    </>
  );
}

/** Review popup for media without a need (keeps its own actions). */
function OtherPopup({ asset, onChanged, onClose }: { asset: Asset; onChanged: () => Promise<unknown>; onClose: () => void }) {
  const act = useAssetActions(onChanged);
  return <MediaPopup asset={asset} act={act} onClose={onClose} />;
}
