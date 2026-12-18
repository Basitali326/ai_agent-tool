"use client";
// A product's own Content page: one row per functional need, each with its images and videos.
// A need can hold several of each (one is the "main" one Noor shows). Click an item to review it
// in the popup: watch, edit the prompt, regenerate, note, approve or reject.
import { useCallback, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Asset, ContentDetail, MediaFile, NeedMedia } from "@/lib/types";
import { ACCEPT, maxMb, uploadAsset, uploadMode } from "@/lib/upload";
import { isMaking, useAssetActions, useMakingPoll, type AssetActions } from "@/lib/media";
import { filterNeeds, needCategories } from "@/lib/needs";
import { Alert, PageSkeleton } from "@/components/ui";
import Pagination from "@/components/Pagination";
import LibraryPicker from "@/components/LibraryPicker";
import MediaCard, { CardButton } from "@/components/media/MediaCard";

// The popup (with its player) loads only when an item is opened.
const MediaPopup = dynamic(() => import("@/components/media/MediaPopup"), { ssr: false });

type Kind = "IMAGE" | "VIDEO";
type Settings = { notes: string; useProductImage: boolean; seconds: "4" | "8" | "12" };
const NEEDS_PER_PAGE = 15;
const LIVE = ["QUEUED", "GENERATING", "PENDING", "APPROVED"];

type Make = {
  busy: string;
  perNeed: number;
  generate: (need: NeedMedia, kind: Kind) => void;
  upload: (need: NeedMedia, kind: Kind, file: File) => void;
  pick: (need: NeedMedia, kind: Kind) => void;
};

/** One need's images or videos: the items, then a tile to add another. */
function MediaStrip({ need, kind, make, act, progress, open }: {
  need: NeedMedia; kind: Kind; make: Make; act: AssetActions; progress: Map<string, Asset>; open: (a: Asset) => void;
}) {
  const items = kind === "IMAGE" ? need.images : need.videos;
  const fileRef = useRef<HTMLInputElement>(null);
  const noun = kind === "VIDEO" ? "video" : "image";
  const tag = `${need.id}-${kind}`;
  const live = items.filter((a) => LIVE.includes(a.status)).length;
  const making = items.some(isMaking);
  const full = live >= make.perNeed;
  const busy = !!make.busy || !!act.busy;

  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-xs font-medium text-slate-500">
        {kind === "VIDEO" ? "Videos" : "Images"} <span className="font-normal">· {live}/{make.perNeed}</span>
      </p>
      <div className="flex gap-3 overflow-x-auto pb-1">
        {items.map((a) => (
          <MediaCard key={a.id} a={a} progress={progress.get(a.id)?.progress} onOpen={open} className="w-28">
            <CardButton onClick={() => open(a)}>Edit</CardButton>
            {a.source === "AI" && !isMaking(a) && (
              <CardButton disabled={busy || making || full} title={full ? `Limit of ${make.perNeed} reached` : "Make a new take"} onClick={() => act.regenerate(a)}>↻</CardButton>
            )}
            {!isMaking(a) && !a.shopifyMediaId && <CardButton danger disabled={busy} aria-label="Delete" onClick={() => act.remove(a)}>Delete</CardButton>}
          </MediaCard>
        ))}
        {!full && (
          <div className="grid w-28 shrink-0 content-center gap-1.5 rounded-lg border border-dashed border-slate-300 p-2">
            {making ? (
              <p className="text-center text-[11px] text-slate-500">One {noun} is being made. Add more when it is done.</p>
            ) : (
              <>
                <button className="btn-primary px-2 py-1 text-xs" disabled={busy} onClick={() => make.generate(need, kind)}>
                  {make.busy === `gen-${tag}` ? "Queuing…" : `Generate`}
                </button>
                <button className="btn-ghost px-2 py-1 text-xs" disabled={busy} onClick={() => fileRef.current?.click()}>
                  {make.busy.startsWith(`up-${tag}`) ? make.busy.split("|")[1] || "Uploading…" : "Upload"}
                </button>
                <button className="btn-ghost px-2 py-1 text-xs" disabled={busy} onClick={() => make.pick(need, kind)}>Library</button>
                <input
                  ref={fileRef}
                  type="file"
                  hidden
                  accept={ACCEPT[kind]}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) make.upload(need, kind, f);
                  }}
                />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function ContentProduct() {
  const { handle } = useParams<{ handle: string }>();
  const storeId = useSearchParams().get("store") ?? "";
  const qc = useQueryClient();
  const key = useMemo(() => ["content", handle, storeId], [handle, storeId]);
  const { data, error: loadError } = useQuery({
    queryKey: key,
    queryFn: () => api<ContentDetail>(`/content/products/${encodeURIComponent(handle)}${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ""}`),
  });
  const { data: mode } = useQuery({ queryKey: ["upload-mode"], queryFn: uploadMode, staleTime: Infinity });
  const reload = useCallback(() => qc.invalidateQueries({ queryKey: key }), [qc, key]);

  const act = useAssetActions(reload);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ text: "", ok: false });
  const [openId, setOpenId] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ need: NeedMedia; kind: Kind } | null>(null);
  const [settings, setSettings] = useState<Settings>({ notes: "", useProductImage: true, seconds: "8" });
  const [find, setFind] = useState("");
  const [category, setCategory] = useState("");
  const [withMedia, setWithMedia] = useState(false);
  const [page, setPage] = useState(1);

  const allItems = useMemo(() => [...(data?.needs.flatMap((n) => [...n.images, ...n.videos]) ?? []), ...(data?.other ?? [])], [data]);
  const progress = useMakingPoll(allItems, reload);

  async function run(tag: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(tag);
    setMsg({ text: "", ok: false });
    act.clearMessage();
    try {
      await fn();
      setMsg({ text: ok, ok: true });
      await reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setBusy("");
    }
  }

  if (!data) return loadError ? <Alert msg={loadError.message} /> : <PageSkeleton />;
  const { product } = data;
  const base = { storeId: product.storeId, productId: product.id };
  const categories = needCategories(data.needs);
  const filtered = filterNeeds(data.needs, category, find).filter((n) => !withMedia || n.images.length || n.videos.length);
  const pages = Math.max(1, Math.ceil(filtered.length / NEEDS_PER_PAGE));
  const current = Math.min(page, pages);
  const shown = filtered.slice((current - 1) * NEEDS_PER_PAGE, current * NEEDS_PER_PAGE);
  const opened = openId ? allItems.find((a) => a.id === openId) : null;
  const filterTo = (f: () => void) => {
    f();
    setPage(1);
  };

  const make: Make = {
    busy,
    perNeed: data.perNeed,
    generate: (need, kind) =>
      run(
        `gen-${need.id}-${kind}`,
        () =>
          api(kind === "IMAGE" ? "/generate/image" : "/generate/video", {
            method: "POST",
            json: { ...base, needId: need.id, prompt: settings.notes, useProductImage: settings.useProductImage, ...(kind === "VIDEO" ? { seconds: settings.seconds } : {}) },
          }),
        `${kind === "IMAGE" ? "Image" : "Video"} for "${need.label}" queued. It shows here when it is ready${kind === "VIDEO" ? " (a few minutes)" : ""}.`,
      ),
    upload: (need, kind, file) => {
      if (!mode) return setMsg({ text: "Upload settings are still loading. Try again.", ok: false });
      const tag = `up-${need.id}-${kind}`;
      run(tag, () => uploadAsset(file, { ...base, kind, title: need.label, needId: need.id }, mode, (p) => setBusy(`${tag}|${p}%`)), `Uploaded for "${need.label}". It waits for approval.`);
    },
    pick: (need, kind) => setPicking({ need, kind }),
  };

  function applyPicked(f: MediaFile) {
    if (!picking) return;
    const { need, kind } = picking;
    run(`pick-${need.id}-${kind}`, () => api("/content/from-library", { method: "POST", json: { ...base, mediaFileId: f.id, needId: need.id } }), `"${f.name}" added to "${need.label}". It waits for approval.`);
  }

  const notice = act.message.text ? act.message : msg;

  return (
    <>
      <Link href="/content" className="mb-4 inline-block text-sm text-slate-600 hover:text-slate-900">← All products</Link>
      <div className="card mb-6 flex flex-wrap items-start gap-5">
        <div className="h-28 w-24 shrink-0 overflow-hidden rounded-lg bg-slate-100">
          {product.imageUrl && <img src={product.imageUrl} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-56 flex-1 space-y-1">
          <h1 className="text-2xl font-semibold">{product.title}</h1>
          <p className="text-sm text-slate-500">
            {product.store.name} · {product.price && parseFloat(product.price) > 0 ? product.price : "Price on request"} · {product.status}
          </p>
          <p className="text-xs text-slate-500">{data.libraryCount} file(s) in the Library for this product</p>
          <a className="text-sm text-brand underline" href={`https://${product.store.shopDomain}/products/${product.handle}`} target="_blank" rel="noreferrer">View on the store</a>
        </div>
      </div>

      <Alert msg={notice.ok ? "" : notice.text} />
      <Alert msg={notice.ok ? notice.text : ""} tone="ok" />

      <section className="card mb-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Images and videos per need</h2>
          <p className="text-sm text-slate-500">
            Each need can hold up to {data.perNeed} images and {data.perNeed} videos for this product, each with its own keyword. The ★ main approved one is what Noor shows when a shopper asks about that need, and it is never generated again by Noor. Click an item to watch, edit, regenerate or review it.
          </p>
        </div>
        <div className="grid gap-4 rounded-xl bg-slate-50 p-4 sm:grid-cols-[1fr_auto_auto]">
          <div>
            <label htmlFor="ai-notes" className="label">Extra instructions for AI (optional)</label>
            <input id="ai-notes" className="input bg-white" maxLength={1000} placeholder="e.g. model seated, warm light" value={settings.notes} onChange={(e) => setSettings({ ...settings, notes: e.target.value })} />
          </div>
          <div>
            <label htmlFor="ai-sec" className="label">Video length</label>
            <select id="ai-sec" className="input bg-white" value={settings.seconds} onChange={(e) => setSettings({ ...settings, seconds: e.target.value as Settings["seconds"] })}>
              <option value="4">4 seconds</option>
              <option value="8">8 seconds</option>
              <option value="12">12 seconds</option>
            </select>
          </div>
          <label className="flex items-end gap-2 pb-2 text-sm">
            <input type="checkbox" checked={settings.useProductImage} disabled={!product.imageUrl} onChange={(e) => setSettings({ ...settings, useProductImage: e.target.checked })} />
            Start from the product photo
          </label>
          {mode && <p className="text-xs text-slate-500 sm:col-span-3">Uploads: images up to {maxMb(mode, "IMAGE")} MB, videos up to {maxMb(mode, "VIDEO")} MB. Everything is saved in the Library.</p>}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input type="search" aria-label="Search needs" className="input max-w-72" placeholder="Search needs: seated, grip, wudu…" value={find} onChange={(e) => filterTo(() => setFind(e.target.value))} />
          <select aria-label="Body function" className="input w-auto" value={category} onChange={(e) => filterTo(() => setCategory(e.target.value))}>
            <option value="">All body functions</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={withMedia} onChange={(e) => filterTo(() => setWithMedia(e.target.checked))} />
            Only needs with media
          </label>
        </div>

        {data.needs.length === 0 ? (
          <p className="text-sm text-slate-500">No needs yet. Add them on the <Link className="underline" href="/needs">Needs</Link> page.</p>
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {shown.length === 0 && <li className="py-6 text-center text-sm text-slate-500">No needs match these filters.</li>}
              {shown.map((n) => (
                <li key={n.id} className="grid gap-4 py-4 lg:grid-cols-[200px_minmax(0,1fr)_minmax(0,1fr)]">
                  <div>
                    <p className="font-medium text-slate-800">{n.label}</p>
                    <p className="text-xs text-slate-500"><code>{n.code}</code>{n.category ? ` · ${n.category}` : ""}</p>
                    {n.helpsWith && <p className="text-xs text-slate-500">For: {n.helpsWith}</p>}
                    {n.prompt && (
                      <details className="mt-1 text-xs text-slate-600">
                        <summary className="cursor-pointer text-slate-500">What it must achieve</summary>
                        <p className="mt-1">{n.prompt}</p>
                      </details>
                    )}
                  </div>
                  <MediaStrip need={n} kind="IMAGE" make={make} act={act} progress={progress} open={(a) => setOpenId(a.id)} />
                  <MediaStrip need={n} kind="VIDEO" make={make} act={act} progress={progress} open={(a) => setOpenId(a.id)} />
                </li>
              ))}
            </ul>
            <Pagination page={current} pageSize={NEEDS_PER_PAGE} total={filtered.length} onPage={(p) => { setPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
          </>
        )}
      </section>

      {data.other.length > 0 && (
        <section className="card">
          <h2 className="mb-1 text-lg font-semibold">Other media for this product</h2>
          <p className="mb-4 text-sm text-slate-500">Made in the studios without a need. These go to the Shopify product gallery when approved.</p>
          <div className="flex flex-wrap gap-3">
            {data.other.map((a) => <MediaCard key={a.id} a={a} progress={progress.get(a.id)?.progress} onOpen={(x) => setOpenId(x.id)} className="w-28" />)}
          </div>
        </section>
      )}

      {opened && <MediaPopup asset={{ ...opened, product: { title: product.title, handle: product.handle } }} act={act} onClose={() => setOpenId(null)} />}
      {picking && <LibraryPicker kind={picking.kind} productId={product.id} onPick={applyPicked} onClose={() => setPicking(null)} />}
    </>
  );
}
