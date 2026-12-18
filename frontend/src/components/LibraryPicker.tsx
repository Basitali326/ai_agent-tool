"use client";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { MediaFile, Paged } from "@/lib/types";
import { useDebounced } from "./ui";
import Pagination from "./Pagination";

export const libraryFileUrl = (f: { id: string; thumbLocation?: string | null }, thumb = false) =>
  `/api/library/${f.id}/file${thumb && f.thumbLocation ? "?thumb=1" : ""}`;

/** Modal to choose an image or video that is already in the Library and not used yet. */
export default function LibraryPicker({
  kind,
  productId,
  onPick,
  onClose,
}: {
  kind: "IMAGE" | "VIDEO";
  productId?: string;
  onPick: (f: MediaFile) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [onlyProduct, setOnlyProduct] = useState(!!productId);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<MediaFile> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  useEffect(() => setPage(1), [q, onlyProduct]);

  useEffect(() => {
    const p = new URLSearchParams({ kind, unlinked: "1", page: String(page), pageSize: "18" });
    if (q) p.set("q", q);
    if (onlyProduct && productId) p.set("productId", productId);
    let live = true;
    api<Paged<MediaFile>>(`/library?${p}`)
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [kind, q, page, onlyProduct, productId]);

  const noun = kind === "VIDEO" ? "video" : "image";
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      className="m-auto w-[min(860px,calc(100vw-2rem))] max-w-none rounded-2xl p-5 backdrop:bg-black/50"
      aria-label={`Choose an ${noun} from the Library`}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Choose an {noun} from the Library</h2>
        <button type="button" aria-label="Close" className="rounded-lg px-2 text-xl leading-none text-slate-500 hover:bg-slate-100" onClick={() => dialog.current?.close()}>×</button>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input type="search" aria-label="Search the Library" className="input max-w-72" placeholder="Search name or tag…" value={search} onChange={(e) => setSearch(e.target.value)} />
        {productId && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyProduct} onChange={(e) => setOnlyProduct(e.target.checked)} />
            Only this product
          </label>
        )}
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      {!data ? (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton aspect-square" />)}</div>
      ) : data.items.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">No unused {noun}s found. Upload them on the Library page first.</p>
      ) : (
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {data.items.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                className="w-full overflow-hidden rounded-lg border border-slate-200 text-left hover:border-slate-900 focus-visible:outline-2 focus-visible:outline-slate-900"
                onClick={() => {
                  onPick(f);
                  dialog.current?.close();
                }}
              >
                <div className="aspect-square bg-slate-100">
                  {kind === "IMAGE" ? (
                    <img src={libraryFileUrl(f, true)} alt={f.alt || f.name} loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <video src={`${libraryFileUrl(f)}#t=0.1`} muted preload="metadata" className="h-full w-full object-cover" />
                  )}
                </div>
                <p className="truncate px-1.5 py-1 text-xs text-slate-700" title={f.name}>{f.name}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
    </dialog>
  );
}
