"use client";
// The edit screen for one need of one product. Every image (or video) of the need is a version:
// v1, v2, v3… The prompt opens filled in (the selected version's own prompt, or the need's
// starting prompt), the admin changes it and makes a new version, which can edit the selected
// image or start again from the product photo. Old versions are kept to compare. Approving a
// version makes it the one shoppers see for this need. Loaded only when opened.
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Asset, MediaFile, NeedMedia } from "@/lib/types";
import { ACCEPT, maxMb, uploadAsset, type UploadMode } from "@/lib/upload";
import { fileUrl, isMaking, promptOf, useAssetActions, useVideoOn, versionOf } from "@/lib/media";
import LibraryPicker from "@/components/LibraryPicker";
import StatusBadge from "./StatusBadge";
import { MediaThumb } from "./MediaCard";
import { useCan } from "@/lib/useAuth";

type Kind = "IMAGE" | "VIDEO";
type Base = "version" | "product" | "needImage" | "none";
type Product = { id: string; storeId: string; title: string; imageUrl: string | null };

const LIVE = ["QUEUED", "GENERATING", "PENDING", "APPROVED"];
const SIZES = [
  ["1024x1536", "Portrait"],
  ["1024x1024", "Square"],
  ["1536x1024", "Landscape"],
] as const;

/** v3, or a fallback number from the list order for items made before versions had numbers. */
const label = (a: Asset, list: Asset[]) => `v${versionOf(a) ?? list.length - list.indexOf(a)}`;

/** Versions oldest first, so v1 is on the left and the newest on the right. */
const oldestFirst = (list: Asset[]) => [...list].sort((x, y) => (versionOf(x) ?? 0) - (versionOf(y) ?? 0) || x.createdAt.localeCompare(y.createdAt));

/** Where a new version starts: the selected image, the product photo, or the need's main image. */
function defaultBase(kind: Kind, selected: Asset | undefined, product: Product): Base {
  // A rejected image is not edited: its mistakes would stay.
  if (selected?.status === "REJECTED" && product.imageUrl) return "product";
  if (kind === "IMAGE" && selected?.filePath) return "version";
  return product.imageUrl ? "product" : "none";
}

export default function NeedStudio({
  need,
  product,
  perNeed,
  initialKind,
  uploadMode,
  progress,
  onChanged,
  onClose,
}: {
  need: NeedMedia;
  product: Product;
  perNeed: number;
  initialKind: Kind;
  uploadMode?: UploadMode;
  progress: Map<string, Asset>;
  onChanged: () => Promise<unknown>;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const act = useAssetActions(onChanged);
  const [kind, setKind] = useState<Kind>(initialKind);
  const versions = useMemo(() => oldestFirst(kind === "IMAGE" ? need.images : need.videos), [kind, need]);
  const mainOf = (k: Kind) => (k === "IMAGE" ? need.images : need.videos).find((a) => a.isMain);
  const [selectedId, setSelectedId] = useState<string | null>(() => (mainOf(initialKind) ?? oldestFirst(initialKind === "IMAGE" ? need.images : need.videos).at(-1))?.id ?? null);
  const selected = versions.find((a) => a.id === selectedId);

  const [prompt, setPrompt] = useState("");
  const [base, setBase] = useState<Base>("product");
  const [size, setSize] = useState<string>("1024x1536");
  const [seconds, setSeconds] = useState("8");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ text: "", ok: false });
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const startPrompt = (selected && promptOf(selected)) || need.prompts[kind];
  // A new selection, or a prompt improved on reject, fills the form from that version (or from the need when there is none yet).
  useEffect(() => {
    setPrompt(startPrompt);
    setBase(defaultBase(kind, selected, product));
    setTitle(selected?.title ?? "");
    setNote(selected?.reviewNote ?? "");
    // Only when the selection or tab changes, not on every poll of the same item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, kind, selected?.nextPrompt]);

  function switchKind(k: Kind) {
    if (k === kind) return;
    setKind(k);
    setSelectedId((mainOf(k) ?? oldestFirst(k === "IMAGE" ? need.images : need.videos).at(-1))?.id ?? null);
    setMsg({ text: "", ok: false });
  }

  // Arrow keys move between versions (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select") || !versions.length) return;
      const i = versions.findIndex((a) => a.id === selectedId);
      if (e.key === "ArrowRight") setSelectedId(versions[Math.min(versions.length - 1, i + 1)].id);
      if (e.key === "ArrowLeft") setSelectedId(versions[Math.max(0, i - 1)].id);
    };
    const d = ref.current;
    d?.addEventListener("keydown", onKey);
    return () => d?.removeEventListener("keydown", onKey);
  }, [versions, selectedId]);

  const live = versions.filter((a) => LIVE.includes(a.status)).length;
  const making = versions.some(isMaking);
  const full = live >= perNeed;
  const blocked = making ? `A ${kind === "VIDEO" ? "video" : "image"} is being made. Make the next one when it is done.` : full ? `This need holds ${perNeed} ${kind === "VIDEO" ? "videos" : "images"}. Reject or delete one to make room.` : "";
  const needImage = need.images.find((a) => a.isMain) ?? need.images.find((a) => a.status === "APPROVED");
  const can = useCan();
  const videoOn = useVideoOn();
  const canGenerate = can("media.generate") && (kind === "IMAGE" || videoOn);
  const canUpload = can("media.upload");
  const canApprove = can("media.approve");
  const canEdit = can("media.edit");
  const working = !!busy || !!act.busy;
  const notice = act.message.text ? act.message : msg;

  /** Runs an action that adds a version, then selects the new one. */
  async function add(tag: string, fn: () => Promise<{ id: string } | unknown>, ok: string) {
    setBusy(tag);
    setMsg({ text: "", ok: false });
    act.clearMessage();
    try {
      const out = (await fn()) as { id?: string } | undefined;
      await onChanged();
      if (out?.id) setSelectedId(out.id);
      setMsg({ text: ok, ok: true });
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setBusy("");
    }
  }

  function generate() {
    const baseAssetId = base === "version" ? selected?.id : base === "needImage" ? needImage?.id : undefined;
    const json = {
      storeId: product.storeId,
      productId: product.id,
      needId: need.id,
      exactPrompt: prompt.trim(),
      title: title.trim() || need.label,
      useProductImage: base === "product",
      baseAssetId,
      ...(kind === "IMAGE" ? { size } : { seconds }),
    };
    add(
      "gen",
      () => api<Asset>(kind === "IMAGE" ? "/generate/image" : "/generate/video", { method: "POST", json }),
      `New version queued. It shows here when it is ready${kind === "VIDEO" ? " (a few minutes)" : ""}.`,
    );
  }

  function upload(file: File) {
    if (!uploadMode) return setMsg({ text: "Upload settings are still loading. Try again.", ok: false });
    add(
      "up",
      () => uploadAsset(file, { storeId: product.storeId, productId: product.id, kind, title: need.label, needId: need.id }, uploadMode, (p) => setBusy(`up|${p}`)),
      "Uploaded as a new version. It waits for approval.",
    );
  }

  function fromLibrary(f: MediaFile) {
    add(
      "lib",
      () => api<Asset>("/content/from-library", { method: "POST", json: { storeId: product.storeId, productId: product.id, mediaFileId: f.id, needId: need.id } }),
      `"${f.name}" added as a new version. It waits for approval.`,
    );
  }

  const nextLabel = `v${Math.max(0, ...versions.map((a) => versionOf(a) ?? 0)) + 1}`;
  const edited = !!selected && (title !== selected.title || note !== (selected.reviewNote ?? ""));
  const baseOf = selected?.jobInput?.baseAssetId ? versions.find((a) => a.id === selected.jobInput?.baseAssetId) : undefined;

  return (
    <dialog
      ref={ref}
      aria-labelledby="studio-title"
      onClose={onClose}
      className="m-auto h-[94dvh] max-h-[94dvh] w-[min(98vw,80rem)] max-w-[98vw] overflow-hidden rounded-2xl p-0 shadow-2xl backdrop:bg-slate-900/60"
    >
      <div className="flex h-full flex-col">
        {/* Header: the need, the Images / Videos switch, close */}
        <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-slate-200 px-5 py-3">
          <div className="min-w-0 flex-1">
            <h2 id="studio-title" className="truncate text-lg font-semibold">{need.label}</h2>
            <p className="truncate text-xs text-slate-500">
              {product.title} · <code>{need.code}</code>{need.category ? ` · ${need.category}` : ""}{need.helpsWith ? ` · For: ${need.helpsWith}` : ""}
            </p>
          </div>
          <div role="tablist" aria-label="Media type" className="flex rounded-lg bg-slate-100 p-1">
            {(["IMAGE", "VIDEO"] as const).map((k) => {
              const n = (k === "IMAGE" ? need.images : need.videos).length;
              return (
                <button
                  key={k}
                  role="tab"
                  aria-selected={kind === k}
                  onClick={() => switchKind(k)}
                  className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${kind === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
                >
                  {k === "IMAGE" ? "Images" : "Videos"} <span className="text-slate-400">{n}</span>
                </button>
              );
            })}
          </div>
          <button className="btn-ghost px-2.5 py-1" aria-label="Close" onClick={() => ref.current?.close()}>✕</button>
        </header>

        {/* Phones: one scrolling column. Wider: preview left, form right, each fitting the screen. */}
        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_minmax(18rem,23rem)] md:overflow-hidden">
          {/* Left: the selected version, then every version of this need */}
          <section aria-label="Versions" className="flex min-h-0 min-w-0 flex-col bg-slate-950">
            {/* The media sits absolutely in this box, so it is always scaled to fit, never cropped. */}
            <div className="relative min-h-[45vh] flex-1 overflow-hidden md:min-h-0">
              {!selected ? (
                <div className="absolute inset-0 m-auto h-fit max-w-sm p-8 text-center text-slate-300">
                  <p className="text-base font-medium text-white">No {kind === "VIDEO" ? "video" : "image"} for this need yet</p>
                  <p className="mt-2 text-sm">{canGenerate ? "The prompt on the right is ready. Generate v1, or upload a file or pick one from the Library." : canUpload ? "Upload a file or pick one from the Library." : "Nothing has been added yet."}</p>
                </div>
              ) : !selected.filePath ? (
                <div className="absolute inset-0 m-auto h-fit p-8 text-center text-sm text-slate-300">
                  {isMaking(selected) ? (
                    <>
                      <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-slate-600 border-t-white" aria-hidden="true" />
                      {selected.status === "QUEUED" ? "Queued…" : `Making ${label(selected, versions)}…`}
                      {progress.get(selected.id)?.progress ? ` ${progress.get(selected.id)?.progress}%` : ""}
                    </>
                  ) : (
                    selected.error ?? "No file"
                  )}
                </div>
              ) : selected.kind === "VIDEO" ? (
                <video key={selected.id} src={fileUrl(selected)} controls playsInline preload="metadata" className="absolute inset-0 h-full w-full object-contain" />
              ) : (
                <img key={selected.id} src={fileUrl(selected)} alt={selected.title || need.label} className="absolute inset-0 h-full w-full object-contain" />
              )}
              {selected && (
                <div className="absolute left-3 top-3 flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-white/90 px-2 py-0.5 text-xs font-semibold text-slate-900">{label(selected, versions)}</span>
                  <StatusBadge s={selected.status} />
                  {selected.isMain && <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white">★ Shoppers see this</span>}
                </div>
              )}
            </div>

            <div className="border-t border-white/10 px-4 py-3">
              <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
                <span>Versions · {live}/{perNeed} in use</span>
                {versions.length > 1 && <span className="hidden sm:inline">← → to switch</span>}
              </div>
              <ol className="flex gap-2.5 overflow-x-auto pb-1">
                {versions.map((a) => (
                  <li key={a.id} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedId(a.id)}
                      aria-current={a.id === selectedId}
                      aria-label={`${label(a, versions)}, ${a.status.toLowerCase()}${a.isMain ? ", shown to shoppers" : ""}`}
                      className={`relative block h-20 w-16 overflow-hidden rounded-md border-2 transition ${a.id === selectedId ? "border-white" : "border-transparent opacity-70 hover:opacity-100"}`}
                    >
                      <MediaThumb a={a} progress={progress.get(a.id)?.progress} />
                      <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[11px] font-semibold text-white">
                        {a.isMain ? "★ " : ""}{label(a, versions)}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`absolute right-1 top-1 h-2 w-2 rounded-full ring-1 ring-white ${
                          a.status === "APPROVED" ? "bg-emerald-500" : a.status === "PENDING" ? "bg-amber-400" : isMaking(a) ? "bg-blue-500" : a.status === "FAILED" ? "bg-red-500" : "bg-slate-400"
                        }`}
                      />
                    </button>
                  </li>
                ))}
                {canGenerate && !full && !making && (
                  <li className="shrink-0">
                    <button
                      type="button"
                      onClick={() => document.getElementById("studio-prompt")?.focus()}
                      className="grid h-20 w-16 place-items-center rounded-md border-2 border-dashed border-white/25 text-xs text-slate-300 hover:border-white/60"
                    >
                      + {nextLabel}
                    </button>
                  </li>
                )}
              </ol>
            </div>
          </section>

          {/* Right: make a new version, then review the selected one */}
          <aside className="flex min-h-0 min-w-0 flex-col md:overflow-y-auto">
            {(canGenerate || canUpload) && (
            <div className="space-y-4 p-5">
              {canGenerate && (
              <>
              <div>
                <div className="flex items-baseline justify-between">
                  <label htmlFor="studio-prompt" className="label">Prompt for {nextLabel}</label>
                  {selected && prompt !== startPrompt && (
                    <button type="button" className="text-xs text-slate-500 underline" onClick={() => setPrompt(startPrompt)}>Undo changes</button>
                  )}
                </div>
                <textarea id="studio-prompt" rows={7} maxLength={4000} className="input text-sm" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                <p className="mt-1 text-xs text-slate-500">
                  {selected?.nextPrompt ? `This is the improved prompt saved with ${label(selected, versions)}.` : selected?.source === "AI" ? `This is the prompt of ${label(selected, versions)}.` : "This is the need's starting prompt."} Add or remove words, then make a new version. The others are kept.
                </p>
              </div>

              <fieldset>
                <legend className="label">Start from</legend>
                <div className="grid gap-1.5 text-sm">
                  {kind === "IMAGE" && selected?.filePath && (
                    <Choice name="base" value="version" cur={base} set={setBase}>Edit {label(selected, versions)} (keeps what works)</Choice>
                  )}
                  {kind === "VIDEO" && needImage && (
                    <Choice name="base" value="needImage" cur={base} set={setBase}>The approved image of this need</Choice>
                  )}
                  {product.imageUrl && <Choice name="base" value="product" cur={base} set={setBase}>The product photo</Choice>}
                  <Choice name="base" value="none" cur={base} set={setBase}>Nothing, a new scene from the prompt</Choice>
                </div>
              </fieldset>

              <div className="flex flex-wrap items-end gap-3">
                {kind === "IMAGE" ? (
                  <label className="text-sm">
                    <span className="label">Shape</span>
                    <select className="input w-36" value={size} onChange={(e) => setSize(e.target.value)}>
                      {SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                ) : (
                  <label className="text-sm">
                    <span className="label">Length</span>
                    <select className="input w-36" value={seconds} onChange={(e) => setSeconds(e.target.value)}>
                      <option value="4">4 seconds</option>
                      <option value="8">8 seconds</option>
                      <option value="12">12 seconds</option>
                    </select>
                  </label>
                )}
                {selected && canEdit && prompt.trim() !== startPrompt && (
                  <button className="btn-ghost" disabled={working} onClick={() => act.save(selected, { nextPrompt: prompt.trim() === selected.prompt ? "" : prompt.trim() })}>Save prompt</button>
                )}
                <button className="btn-primary flex-1" disabled={working || !!blocked || prompt.trim().length < 3} onClick={generate}>
                  {busy === "gen" ? "Queuing…" : `Generate ${nextLabel}`}
                </button>
              </div>
              </>
              )}

              {canUpload && (
              <div className="flex gap-2">
                <button className="btn-ghost flex-1" disabled={working || !!blocked} onClick={() => fileRef.current?.click()}>
                  {busy.startsWith("up") ? `Uploading ${busy.split("|")[1] ?? ""}%` : "Upload a file"}
                </button>
                <button className="btn-ghost flex-1" disabled={working || !!blocked} onClick={() => setPicking(true)}>From Library</button>
                <input
                  ref={fileRef}
                  type="file"
                  hidden
                  accept={ACCEPT[kind]}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) upload(f);
                  }}
                />
              </div>
              )}
              <p className="text-xs text-slate-500">
                {blocked || `${canGenerate ? "AI versions use credits and count towards today's limit." : kind === "VIDEO" && !videoOn ? "Making videos with AI is switched off for now." : ""}${uploadMode ? ` Uploads up to ${maxMb(uploadMode, kind)} MB.` : ""}`}
              </p>
            </div>
            )}

            {selected && (
              <div className="space-y-4 border-t border-slate-200 bg-slate-50/60 p-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Review {label(selected, versions)}</h3>
                  <span className="text-xs text-slate-500">
                    {selected.source === "AI" ? "AI" : "Uploaded"}{baseOf ? ` · edited from ${label(baseOf, versions)}` : ""} · {new Date(selected.createdAt).toLocaleDateString()}
                  </span>
                </div>
                {selected.isMain && (
                  <p className="rounded-lg bg-brand/10 px-3 py-2 text-xs text-brand">Shoppers see this version when they ask about “{need.label}”.</p>
                )}
                <div>
                  <label htmlFor="studio-title-input" className="label">Title shown in the chat</label>
                  <input id="studio-title-input" className="input bg-white" maxLength={80} readOnly={!canEdit} value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="studio-note" className="label">Review note</label>
                  <textarea id="studio-note" rows={2} maxLength={1000} className="input bg-white text-sm" placeholder="What is good or wrong with it" readOnly={!canEdit && !canApprove} value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
                {selected.error && !isMaking(selected) && <p className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{selected.error}</p>}

                <div className="flex flex-wrap gap-2">
                  {canApprove && (selected.status === "PENDING" || selected.status === "REJECTED") && (
                    <button className="btn-primary flex-1" disabled={working} onClick={() => act.approve(selected, note, true)}>
                      Approve · show to shoppers
                    </button>
                  )}
                  {canApprove && selected.status === "APPROVED" && !selected.isMain && (
                    <button className="btn-primary flex-1" disabled={working} onClick={() => act.makeMain(selected)}>★ Show this to shoppers</button>
                  )}
                  {canApprove && selected.status === "PENDING" && (
                    <button className="btn-ghost" disabled={working} onClick={() => act.reject(selected, note)}>Reject</button>
                  )}
                  {canApprove && selected.status === "APPROVED" && (
                    <button className="btn-ghost" disabled={working} onClick={() => act.unpublish(selected)}>Unpublish</button>
                  )}
                  {edited && canEdit && <button className="btn-ghost" disabled={working} onClick={() => act.save(selected, { title, reviewNote: note })}>Save</button>}
                  {can("media.delete") && !isMaking(selected) && !selected.shopifyMediaId && (
                    <button
                      className="btn-ghost text-red-700"
                      disabled={working}
                      onClick={async () => {
                        if (await act.remove(selected)) setSelectedId(versions.filter((a) => a.id !== selected.id).at(-1)?.id ?? null);
                      }}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            )}

            {notice.text && (
              <p role={notice.ok ? "status" : "alert"} className={`mx-5 mb-5 rounded-lg p-2.5 text-xs ${notice.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                {notice.text}
              </p>
            )}
          </aside>
        </div>
      </div>
      {picking && <LibraryPicker kind={kind} productId={product.id} onPick={fromLibrary} onClose={() => setPicking(false)} />}
    </dialog>
  );
}

function Choice({ name, value, cur, set, children }: { name: string; value: Base; cur: Base; set: (v: Base) => void; children: React.ReactNode }) {
  return (
    <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 transition ${cur === value ? "border-slate-900 bg-white" : "border-slate-200 hover:border-slate-400"}`}>
      <input type="radio" name={name} value={value} checked={cur === value} onChange={() => set(value)} />
      {children}
    </label>
  );
}
