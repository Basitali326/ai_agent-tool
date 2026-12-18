"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import type { Asset, ContentDetail, MediaFile, NeedMedia } from "@/lib/types";
import { ACCEPT, maxMb, uploadAsset, uploadMode, type UploadMode } from "@/lib/upload";
import { Alert, Badge, PageSkeleton } from "@/components/ui";
import LibraryPicker from "@/components/LibraryPicker";
import { filterNeeds, needCategories } from "@/lib/needs";

type Kind = "IMAGE" | "VIDEO";
type Settings = { notes: string; useProductImage: boolean; seconds: "4" | "8" | "12" };
type Actions = {
  busy: string;
  generate: (need: NeedMedia, kind: Kind) => void;
  upload: (need: NeedMedia, kind: Kind, file: File) => void;
  pick: (need: NeedMedia, kind: Kind) => void;
  review: (a: Asset, action: "approve" | "reject") => void;
};

const fileUrl = (a: Asset) => `/api/assets/${a.id}/file`;
/** A rejected or failed item no longer blocks making a new one. */
const canMake = (a: Asset | null) => !a || a.status === "REJECTED" || a.status === "FAILED";

function Preview({ a }: { a: Asset }) {
  if (!a.filePath) return <div className="grid h-full place-items-center p-2 text-center text-xs text-slate-500">{a.status === "GENERATING" ? "Making…" : a.error ?? "No file"}</div>;
  return a.kind === "VIDEO" ? (
    <video src={fileUrl(a)} controls preload="metadata" className="h-full w-full object-cover" />
  ) : (
    <a href={fileUrl(a)} target="_blank" rel="noreferrer"><img src={fileUrl(a)} alt={a.title || a.prompt} loading="lazy" className="h-full w-full object-cover" /></a>
  );
}

/** One need's image or video: the saved item, or the ways to make one. */
function MediaCell({ need, kind, act }: { need: NeedMedia; kind: Kind; act: Actions }) {
  const a = kind === "IMAGE" ? need.image : need.video;
  const fileRef = useRef<HTMLInputElement>(null);
  const key = `${need.id}-${kind}`;
  const noun = kind === "VIDEO" ? "video" : "image";
  return (
    <div className="flex gap-3">
      <div className="h-24 w-24 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
        {a ? <Preview a={a} /> : <div className="grid h-full place-items-center text-xs text-slate-400">No {noun}</div>}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        {a && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge s={a.status} />
            {a.keyword && <code className="truncate text-[11px] text-slate-500" title="Unique keyword: Noor reuses this item">{a.keyword}</code>}
          </div>
        )}
        {a && (a.status === "PENDING" || a.status === "REJECTED") && (
          <div className="flex flex-wrap gap-1.5">
            <button className="btn-ghost px-2.5 py-1 text-xs" disabled={!!act.busy} onClick={() => act.review(a, "approve")}>Approve</button>
            {a.status === "PENDING" && <button className="btn-ghost px-2.5 py-1 text-xs" disabled={!!act.busy} onClick={() => act.review(a, "reject")}>Reject</button>}
          </div>
        )}
        {canMake(a) ? (
          <div className="flex flex-wrap gap-1.5">
            <button className="btn-primary px-2.5 py-1 text-xs" disabled={!!act.busy} onClick={() => act.generate(need, kind)}>
              {act.busy === `gen-${key}` ? (kind === "IMAGE" ? "Making… (~30s)" : "Starting…") : `Generate ${noun}`}
            </button>
            <button className="btn-ghost px-2.5 py-1 text-xs" disabled={!!act.busy} onClick={() => fileRef.current?.click()}>
              {act.busy.startsWith(`up-${key}`) ? act.busy.split("|")[1] || "Uploading…" : "Upload"}
            </button>
            <button className="btn-ghost px-2.5 py-1 text-xs" disabled={!!act.busy} onClick={() => act.pick(need, kind)}>From Library</button>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept={ACCEPT[kind]}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) act.upload(need, kind, f);
              }}
            />
          </div>
        ) : (
          a?.status !== "GENERATING" && <p className="text-xs text-slate-500">Saved. Noor reuses it, it is not made again.</p>
        )}
      </div>
    </div>
  );
}

/** A product's own page: one row per need with its image and video, made once and reused by Noor. */
export default function ContentProduct() {
  const { handle } = useParams<{ handle: string }>();
  const storeId = useSearchParams().get("store") ?? "";
  const [data, setData] = useState<ContentDetail | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [mode, setMode] = useState<UploadMode | null>(null);
  const [picking, setPicking] = useState<{ need: NeedMedia; kind: Kind } | null>(null);
  const [settings, setSettings] = useState<Settings>({ notes: "", useProductImage: true, seconds: "8" });
  const [find, setFind] = useState("");
  const [category, setCategory] = useState("");
  const [withMedia, setWithMedia] = useState(false);

  const load = useCallback(async () => {
    try {
      const q = storeId ? `?storeId=${encodeURIComponent(storeId)}` : "";
      setData(await api<ContentDetail>(`/content/products/${encodeURIComponent(handle)}${q}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [handle, storeId]);

  useEffect(() => {
    load();
    uploadMode().then(setMode).catch(() => undefined);
  }, [load]);

  // Videos take minutes: poll the ones being made until they finish.
  const making = data?.needs.flatMap((n) => [n.video, n.image]).filter((a): a is Asset => a?.status === "GENERATING" && a.kind === "VIDEO") ?? [];
  const makingIds = making.map((a) => a.id).join(",");
  useEffect(() => {
    if (!makingIds) return;
    const t = setInterval(async () => {
      const done = await Promise.all(
        makingIds.split(",").map((id) => api<Asset>(`/generate/video/${id}/refresh`, { method: "POST" }).then((a) => a.status !== "GENERATING").catch(() => false)),
      );
      if (done.some(Boolean)) load();
    }, 10_000);
    return () => clearInterval(t);
  }, [makingIds, load]);

  async function run(tag: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(tag);
    setError("");
    setMsg("");
    try {
      await fn();
      setMsg(ok);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (!data) return error ? <Alert msg={error} /> : <PageSkeleton />;
  const { product } = data;
  const categories = needCategories(data.needs);
  const needs = filterNeeds(data.needs, category, find).filter((n) => !withMedia || n.image || n.video);
  const base = { storeId: product.storeId, productId: product.id };

  const act: Actions = {
    busy,
    generate: (need, kind) =>
      run(
        `gen-${need.id}-${kind}`,
        () =>
          kind === "IMAGE"
            ? api("/generate/image", { method: "POST", json: { ...base, needId: need.id, prompt: settings.notes, useProductImage: settings.useProductImage } })
            : api("/generate/video", { method: "POST", json: { ...base, needId: need.id, prompt: settings.notes, seconds: settings.seconds } }),
        kind === "IMAGE" ? `Image for "${need.label}" made. It waits for approval.` : `Video for "${need.label}" started. It takes a few minutes.`,
      ),
    upload: (need, kind, file) => {
      if (!mode) return setError("Upload settings are still loading. Try again.");
      const tag = `up-${need.id}-${kind}`;
      run(tag, () => uploadAsset(file, { ...base, kind, title: need.label, needId: need.id }, mode, (p) => setBusy(`${tag}|${p}%`)), `Uploaded for "${need.label}". It waits for approval.`);
    },
    pick: (need, kind) => setPicking({ need, kind }),
    review: (a, action) =>
      run(`rev-${a.id}`, () => api(`/assets/${a.id}/${action}`, { method: "POST" }), action === "approve" ? "Approved and published to Shopify." : "Rejected. You can make a new one."),
  };

  function applyPicked(f: MediaFile) {
    if (!picking) return;
    const { need, kind } = picking;
    run(`pick-${need.id}-${kind}`, () => api("/content/from-library", { method: "POST", json: { ...base, mediaFileId: f.id, needId: need.id } }), `"${f.name}" is now the ${kind === "VIDEO" ? "video" : "image"} for "${need.label}".`);
  }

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

      <Alert msg={error} />
      <Alert msg={msg} tone="ok" />

      <section className="card mb-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Images and videos per need</h2>
          <p className="text-sm text-slate-500">
            Each need gets one image and one video for this product, with a unique keyword. Once made it is reused: Noor shows it when a shopper asks, and it is not generated again. Reject or delete it to make a new one.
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
          <input type="search" aria-label="Search needs" className="input max-w-72" placeholder="Search needs: seated, grip, wudu…" value={find} onChange={(e) => setFind(e.target.value)} />
          <select aria-label="Body function" className="input w-auto" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All body functions</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={withMedia} onChange={(e) => setWithMedia(e.target.checked)} />
            Only needs with media
          </label>
          <p className="ml-auto text-xs text-slate-500">Showing {needs.length} of {data.needs.length} needs</p>
        </div>

        {data.needs.length === 0 ? (
          <p className="text-sm text-slate-500">No needs yet. Add them on the <Link className="underline" href="/needs">Needs</Link> page.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {needs.length === 0 && <li className="py-6 text-center text-sm text-slate-500">No needs match these filters.</li>}
            {needs.map((n) => (
              <li key={n.id} className="grid gap-4 py-4 lg:grid-cols-[220px_1fr_1fr]">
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
                  {n.history > 0 && <p className="mt-1 text-xs text-slate-400">{n.history} older version(s) in Approvals</p>}
                </div>
                <MediaCell need={n} kind="IMAGE" act={act} />
                <MediaCell need={n} kind="VIDEO" act={act} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.other.length > 0 && (
        <section className="card">
          <h2 className="mb-1 text-lg font-semibold">Other media for this product</h2>
          <p className="mb-4 text-sm text-slate-500">Made in the studios without a need, or older versions. Manage them in <Link className="underline" href="/approvals">Approvals</Link>.</p>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
            {data.other.map((a) => (
              <li key={a.id} className="overflow-hidden rounded-lg border border-slate-200">
                <div className="aspect-square bg-slate-50"><Preview a={a} /></div>
                <div className="p-1.5"><Badge s={a.status} /></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {picking && <LibraryPicker kind={picking.kind} productId={product.id} onPick={applyPicked} onClose={() => setPicking(null)} />}
    </>
  );
}
