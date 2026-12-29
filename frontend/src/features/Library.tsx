"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCan } from "@/lib/useAuth";
import type { LibrarySummary, MediaFile, MediaKind, Paged } from "@/lib/types";
import { Alert, PageHeader, useDebounced } from "@/components/ui";
import Pagination from "@/components/Pagination";
import LazyVideoFrame from "@/components/media/LazyVideoFrame";
import { useConfirm } from "@/components/ConfirmDialog";

type Mode = { driver: "local" | "blob"; blob: boolean; maxMb: number; types: string[]; virusScan: boolean; optimize: boolean };
type View = "grid" | "list";
type Job = { key: string; name: string; status: string; error?: boolean };

const KIND_TABS: [MediaKind | "", string][] = [
  ["", "All"],
  ["IMAGE", "Images"],
  ["VIDEO", "Videos"],
  ["AUDIO", "Audio"],
  ["DOCUMENT", "Documents"],
  ["OTHER", "Other"],
];
const PAGE_SIZE = 24;

export const fileUrl = (f: { id: string }, download = false) => `/api/library/${f.id}/file${download ? "?download=1" : ""}`;
const thumbUrl = (f: MediaFile) => `/api/library/${f.id}/file${f.thumbLocation ? "?thumb=1" : ""}`;
const SOURCE: Record<MediaFile["source"], string> = { UPLOAD: "Uploaded", AI: "AI generated", SHOPIFY: "From Shopify" };

export function formatSize(b: number) {
  if (!b) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  return `${(b / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}

const ext = (f: MediaFile) => (f.name.match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? f.mimeType.split("/")[1] ?? "file").slice(0, 5).toUpperCase();

/** Small preview: the image, a video frame, or a type badge. */
function Thumb({ f, big = false }: { f: MediaFile; big?: boolean }) {
  if (f.kind === "IMAGE")
    return <img src={big ? fileUrl(f) : thumbUrl(f)} alt={f.alt || f.name} loading="lazy" className={`h-full w-full ${big ? "object-contain" : "object-cover"}`} />;
  if (f.kind === "VIDEO")
    return big ? (
      <video src={fileUrl(f)} controls className="h-full w-full object-contain" />
    ) : (
      <LazyVideoFrame src={fileUrl(f)} />
    );
  if (big && f.kind === "AUDIO") return <div className="grid h-full w-full place-items-center p-6"><audio src={fileUrl(f)} controls className="w-full" /></div>;
  if (big && f.mimeType === "application/pdf") return <iframe src={fileUrl(f)} title={f.name} className="h-full w-full bg-white" />;
  return (
    <div className="grid h-full w-full place-items-center bg-slate-50">
      <span className="rounded-md bg-slate-200 px-2.5 py-1 text-xs font-semibold tracking-wide text-slate-700">{ext(f)}</span>
    </div>
  );
}

export default function Library() {
  const can = useCan();
  const canUpload = can("library.upload");
  const [summary, setSummary] = useState<LibrarySummary | null>(null);
  const [data, setData] = useState<Paged<MediaFile> | null>(null);
  const [kind, setKind] = useState<MediaKind | "">("");
  const [folder, setFolder] = useState("*");
  const [source, setSource] = useState("");
  const [sort, setSort] = useState("new");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [page, setPage] = useState(1);
  const [view, setView] = useState<View>("grid");
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [drag, setDrag] = useState(false);
  const [uploadFolder, setUploadFolder] = useState("");
  const [uploadTags, setUploadTags] = useState("");
  const [open, setOpen] = useState<MediaFile | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => setPage(1), [q]);

  // Grid or list is remembered on this browser.
  useEffect(() => {
    const v = localStorage.getItem("library-view");
    if (v === "grid" || v === "list") setView(v);
  }, []);
  const changeView = (v: View) => {
    setView(v);
    localStorage.setItem("library-view", v);
  };

  const loadSummary = useCallback(() => api<LibrarySummary>("/library/summary").then(setSummary).catch((e: Error) => setError(e.message)), []);
  const load = useCallback(async () => {
    const p = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), sort });
    if (kind) p.set("kind", kind);
    if (folder !== "*") p.set("folder", folder);
    if (source) p.set("source", source);
    if (q) p.set("q", q);
    try {
      setData(await api<Paged<MediaFile>>(`/library?${p}`));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [page, sort, kind, folder, source, q]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  // New uploads go to the folder being viewed.
  useEffect(() => {
    if (folder !== "*") setUploadFolder(folder);
  }, [folder]);

  const refresh = () => {
    load();
    loadSummary();
  };

  async function uploadFiles(list: File[]) {
    if (!list.length) return;
    let mode: Mode;
    try {
      mode = await api<Mode>("/library/mode");
    } catch (e) {
      return toast.error((e as Error).message);
    }
    const batch = list.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, status: "Waiting…" }));
    setJobs((j) => [...batch, ...j].slice(0, 30));
    const set = (key: string, status: string, err = false) => setJobs((j) => j.map((x) => (x.key === key ? { ...x, status, error: err } : x)));
    const meta = { folder: uploadFolder.trim(), tags: uploadTags };

    let failed = 0;
    for (const [i, file] of list.entries()) {
      const key = batch[i].key;
      try {
        if (file.size > mode.maxMb * 1048576) throw new Error(`Larger than ${mode.maxMb} MB`);
        if (!mode.types.includes(file.type)) throw new Error(`File type not allowed (${file.type || "unknown"})`);
        set(key, "Uploading…");
        if (mode.blob) {
          const blob = await upload(`incoming/${file.name}`, file, {
            access: "public",
            handleUploadUrl: "/api/library/blob",
            clientPayload: JSON.stringify(meta),
            multipart: file.size > 50 * 1048576,
            onUploadProgress: (p) => set(key, `Uploading… ${Math.round(p.percentage)}%`),
          });
          set(key, "Scanning for viruses… (up to 30 seconds)");
          await api("/library/register", { method: "POST", json: { ...meta, url: blob.url, name: file.name, mimeType: file.type } });
        } else {
          const p = new URLSearchParams(meta);
          await api(`/library/direct?${p}`, {
            method: "POST",
            body: file,
            headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name) },
          });
        }
        set(key, "Saved");
      } catch (e) {
        failed++;
        set(key, (e as Error).message, true);
      }
    }
    const saved = list.length - failed;
    if (saved) toast.ok(saved === 1 ? "1 file saved in the Library." : `${saved} files saved in the Library.`);
    if (failed) toast.error(`${failed === 1 ? "1 file was" : `${failed} files were`} not saved. The reason is in the upload list.`);
    if (fileRef.current) fileRef.current.value = "";
    refresh();
  }

  async function importShopify() {
    setImporting(true);
    try {
      const r = await api<{ imported: number; skipped: number; errors: string[] }>("/library/import-shopify", { method: "POST", json: {} });
      toast.ok(`Imported ${r.imported} file(s) from Shopify${r.skipped ? `, ${r.skipped} already here or not supported` : ""}.`);
      if (r.errors.length) toast.error(`Some files failed: ${r.errors.slice(0, 3).join("; ")}`);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setImporting(false);
    }
  }

  const counts = summary?.kinds ?? {};
  const folders = summary?.folders ?? [];

  return (
    <>
      <PageHeader
        title="Library"
        sub="Every image, video and file in the portal. AI images and videos and Content uploads are saved here automatically."
      >
        {canUpload && (
          <div className="flex shrink-0 gap-2">
            <button className="btn-ghost" disabled={importing} onClick={importShopify}>{importing ? "Importing…" : "Import from Shopify"}</button>
            <button className="btn-primary" onClick={() => fileRef.current?.click()}>Upload files</button>
          </div>
        )}
      </PageHeader>
      <Alert msg={error} />

      {canUpload && (
      <div
        className={`card mb-6 border-2 border-dashed transition-colors ${drag ? "border-brand bg-pink-50/40" : "border-slate-200"}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          uploadFiles(Array.from(e.dataTransfer.files));
        }}
      >
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => uploadFiles(Array.from(e.target.files ?? []))} />
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-56 flex-1">
            <p className="text-sm font-medium text-slate-800">Drag and drop files here, or <button type="button" className="text-brand underline" onClick={() => fileRef.current?.click()}>browse</button></p>
            <p className="text-xs text-slate-500">
              Images, videos, audio, PDF, Word, Excel, PowerPoint, CSV and ZIP. Up to 200 MB each. Every file is checked: real file type, virus scan, and images are optimised (WebP, max 2048 px, location data removed).
            </p>
          </div>
          <div className="w-48">
            <label htmlFor="up-folder" className="label">Save to folder</label>
            <input id="up-folder" className="input" list="lib-folders" placeholder="No folder" maxLength={80} value={uploadFolder} onChange={(e) => setUploadFolder(e.target.value)} />
          </div>
          <div className="w-56">
            <label htmlFor="up-tags" className="label">Tags</label>
            <input id="up-tags" className="input" placeholder="abaya, closure, weak-hands" value={uploadTags} onChange={(e) => setUploadTags(e.target.value)} />
          </div>
        </div>
        <datalist id="lib-folders">
          {folders.map((f) => <option key={f.name} value={f.name} />)}
        </datalist>
        {jobs.length > 0 && (
          <ul className="mt-4 max-h-40 space-y-1 overflow-y-auto text-sm" aria-live="polite">
            {jobs.map((j) => (
              <li key={j.key} className="flex justify-between gap-4">
                <span className="truncate text-slate-700">{j.name}</span>
                <span className={`shrink-0 ${j.error ? "text-red-700" : j.status === "Saved" ? "text-emerald-700" : "text-slate-500"}`}>{j.status}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="File type" className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1">
          {KIND_TABS.map(([k, label]) => {
            const n = k ? counts[k] ?? 0 : summary?.total ?? 0;
            if (k && !n && kind !== k) return null;
            return (
              <button
                key={label}
                role="tab"
                aria-selected={kind === k}
                onClick={() => {
                  setKind(k);
                  setPage(1);
                }}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${kind === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
              >
                {label} <span className="text-slate-400">{n}</span>
              </button>
            );
          })}
        </div>
        <input type="search" aria-label="Search files" className="input max-w-64" placeholder="Search name, tag, product…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select aria-label="Folder" className="input w-auto" value={folder} onChange={(e) => { setFolder(e.target.value); setPage(1); }}>
          <option value="*">All folders</option>
          <option value="">No folder</option>
          {folders.map((f) => <option key={f.name} value={f.name}>{f.name} ({f.count})</option>)}
        </select>
        <select aria-label="Source" className="input w-auto" value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }}>
          <option value="">Uploaded and AI</option>
          <option value="UPLOAD">Uploaded</option>
          <option value="AI">AI generated</option>
          <option value="SHOPIFY">From Shopify</option>
        </select>
        <select aria-label="Sort" className="input w-auto" value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
          <option value="new">Newest first</option>
          <option value="old">Oldest first</option>
          <option value="name">Name A–Z</option>
          <option value="size">Largest first</option>
        </select>
        <div role="radiogroup" aria-label="View" className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
          {(["grid", "list"] as const).map((v) => (
            <button
              key={v}
              role="radio"
              aria-checked={view === v}
              onClick={() => changeView(v)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium capitalize ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
            >
              {v}
            </button>
          ))}
        </div>
        {summary && (
          <p className="ml-auto text-xs text-slate-500">
            {summary.total} files · {formatSize(summary.totalSize)} · stored {summary.driver === "local" ? "on this computer" : "in the cloud (Vercel Blob)"}
          </p>
        )}
      </div>

      {!data ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {Array.from({ length: 12 }, (_, i) => <div key={i} className="skeleton aspect-square" />)}
        </div>
      ) : data.items.length === 0 ? (
        <div className="card text-center text-sm text-slate-500">{q || kind || folder !== "*" || source ? "No files match these filters." : "The library is empty. Upload your first files above."}</div>
      ) : view === "list" ? (
        <FileTable files={data.items} onOpen={setOpen} />
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {data.items.map((f) => (
            <li key={f.id}>
              <button
                className="group w-full overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition hover:border-slate-400 focus-visible:outline-2 focus-visible:outline-slate-900"
                onClick={() => setOpen(f)}
              >
                <div className="aspect-square overflow-hidden bg-slate-100"><Thumb f={f} /></div>
                <div className="space-y-0.5 p-2.5">
                  <p className="truncate text-sm font-medium text-slate-800" title={f.name}>{f.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {ext(f)} · {formatSize(f.size)}{f.source !== "UPLOAD" ? ` · ${f.source === "AI" ? "AI" : "Shopify"}` : ""}{f.folder ? ` · ${f.folder}` : ""}
                  </p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      {open && (
        <FileDetails
          file={open}
          folders={folders.map((f) => f.name)}
          onClose={() => setOpen(null)}
          onChange={(f) => {
            setOpen(f);
            refresh();
          }}
          onDeleted={() => {
            setOpen(null);
            refresh();
          }}
        />
      )}
    </>
  );
}

/** List view: one row per file with its details. */
function FileTable({ files, onOpen }: { files: MediaFile[]; onOpen: (f: MediaFile) => void }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 font-medium">File</th>
            <th className="px-3 py-2 font-medium">Type</th>
            <th className="px-3 py-2 font-medium">Size</th>
            <th className="px-3 py-2 font-medium">Folder</th>
            <th className="px-3 py-2 font-medium">Product</th>
            <th className="px-3 py-2 font-medium">Source</th>
            <th className="px-3 py-2 font-medium">Added</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {files.map((f) => (
            <tr key={f.id} className="cursor-pointer hover:bg-slate-50" onClick={() => onOpen(f)}>
              <td className="px-3 py-2">
                <button className="flex max-w-80 items-center gap-3 text-left" onClick={(e) => { e.stopPropagation(); onOpen(f); }}>
                  <span className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-slate-100"><Thumb f={f} /></span>
                  <span className="truncate font-medium text-slate-800" title={f.name}>{f.name}</span>
                </button>
              </td>
              <td className="px-3 py-2 text-slate-600">{ext(f)}</td>
              <td className="px-3 py-2 text-slate-600">{formatSize(f.size)}</td>
              <td className="px-3 py-2 text-slate-600">{f.folder || "—"}</td>
              <td className="max-w-48 truncate px-3 py-2 text-slate-600">{f.product?.title ?? "—"}</td>
              <td className="px-3 py-2 text-slate-600">{SOURCE[f.source]}</td>
              <td className="whitespace-nowrap px-3 py-2 text-slate-600">{new Date(f.createdAt).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FileDetails({
  file,
  folders,
  onClose,
  onChange,
  onDeleted,
}: {
  file: MediaFile;
  folders: string[];
  onClose: () => void;
  onChange: (f: MediaFile) => void;
  onDeleted: () => void;
}) {
  const confirm = useConfirm();
  const can = useCan();
  const canEdit = can("library.edit");
  const [name, setName] = useState(file.name);
  const [alt, setAlt] = useState(file.alt);
  const [folder, setFolder] = useState(file.folder);
  const [tags, setTags] = useState(file.tags.join(", "));
  const [busy, setBusy] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  useEffect(() => {
    setName(file.name);
    setAlt(file.alt);
    setFolder(file.folder);
    setTags(file.tags.join(", "));
  }, [file]);

  const dirty = name !== file.name || alt !== file.alt || folder !== file.folder || tags !== file.tags.join(", ");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    try {
      const f = await api<MediaFile>(`/library/${file.id}`, { method: "PATCH", json: { name, alt, folder, tags } });
      toast.ok("Saved.");
      onChange(f);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    if (!(await confirm({ title: `Delete "${file.name}"?`, body: "It is removed from the Library and storage. This can't be undone.", confirmLabel: "Delete", danger: true }))) return;
    setBusy("delete");
    try {
      await api(`/library/${file.id}`, { method: "DELETE" });
      toast.ok("File deleted.");
      onDeleted();
    } catch (err) {
      toast.error((err as Error).message);
      setBusy("");
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(fileUrl(file), location.origin).toString());
      toast.ok("Link copied.");
    } catch {
      toast.error("Could not copy the link.");
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      className="m-auto w-[min(960px,calc(100vw-2rem))] max-w-none rounded-2xl p-0 backdrop:bg-black/50"
      aria-label={file.name}
    >
      <div className="grid md:grid-cols-[1fr_340px]">
        <div className="h-72 bg-slate-100 md:h-[560px]"><Thumb f={file} big /></div>
        <form onSubmit={save} className="flex flex-col gap-3 p-5">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-lg font-semibold">File details</h2>
            <button type="button" aria-label="Close" className="rounded-lg px-2 text-xl leading-none text-slate-500 hover:bg-slate-100" onClick={() => dialog.current?.close()}>×</button>
          </div>
          <div>
            <label htmlFor="fd-name" className="label">Name</label>
            <input id="fd-name" className="input" readOnly={!canEdit} required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label htmlFor="fd-alt" className="label">Alt text / description</label>
            <textarea id="fd-alt" rows={2} className="input" readOnly={!canEdit} maxLength={500} value={alt} onChange={(e) => setAlt(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fd-folder" className="label">Folder</label>
              <input id="fd-folder" className="input" readOnly={!canEdit} list="fd-folders" maxLength={80} placeholder="No folder" value={folder} onChange={(e) => setFolder(e.target.value)} />
              <datalist id="fd-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
            </div>
            <div>
              <label htmlFor="fd-tags" className="label">Tags</label>
              <input id="fd-tags" className="input" readOnly={!canEdit} placeholder="comma separated" value={tags} onChange={(e) => setTags(e.target.value)} />
            </div>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-slate-600">
            <dt className="text-slate-400">Type</dt><dd>{file.mimeType || file.kind}</dd>
            <dt className="text-slate-400">Size</dt><dd>{formatSize(file.size)}</dd>
            <dt className="text-slate-400">Added</dt><dd>{new Date(file.createdAt).toLocaleString()}</dd>
            <dt className="text-slate-400">Source</dt><dd>{SOURCE[file.source]}</dd>
            {file.width && file.height ? (<><dt className="text-slate-400">Pixels</dt><dd>{file.width} × {file.height}</dd></>) : null}
            <dt className="text-slate-400">Virus scan</dt><dd>{file.scanStatus === "CLEAN" ? "Passed" : "Not scanned"}</dd>
            {file.product && (<><dt className="text-slate-400">Product</dt><dd className="truncate">{file.product.title}</dd></>)}
            {file.store && (<><dt className="text-slate-400">Store</dt><dd>{file.store.name}</dd></>)}
          </dl>
          {file.assetId && <p className="rounded-lg bg-slate-50 p-2 text-xs text-slate-600">Used in Content{file.product ? ` for ${file.product.title}` : ""}. Delete it there to remove the file.</p>}
          <div className="mt-auto flex flex-wrap gap-2 pt-2">
            {canEdit && <button className="btn-primary" disabled={!dirty || !!busy}>{busy === "save" ? "Saving…" : "Save"}</button>}
            <button type="button" className="btn-ghost" onClick={copyLink}>Copy link</button>
            <a className="btn-ghost" href={fileUrl(file, true)}>Download</a>
            {can("library.delete") && (
              <button type="button" className="btn-ghost ml-auto text-red-700" disabled={!!file.assetId || !!busy} onClick={remove}>
                {busy === "delete" ? "Deleting…" : "Delete"}
              </button>
            )}
          </div>
        </form>
      </div>
    </dialog>
  );
}
