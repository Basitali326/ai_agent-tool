"use client";
import { useCallback, useEffect, useState } from "react";
import Pagination from "@/components/Pagination";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { KnowledgeDoc, Store, SyncAll } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import { useConfirm } from "@/components/ConfirmDialog";

type Data = { cachedAnswers: number; docs: KnowledgeDoc[]; total: number; page: number; pageSize: number };

const MAX_BYTES = 3 * 1024 * 1024;
const KIND = { STORE: "Store info", POLICY: "Policy", PAGE: "Page", FILE: "File" } as const;

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Could not read the file"));
    r.readAsDataURL(file);
  });

export default function Knowledge() {
  const can = useCan();
  const confirm = useConfirm();
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [openId, setOpenId] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!storeId && stores.data?.[0]) setStoreId(stores.data[0].id);
  }, [stores.data, storeId]);

  const load = useCallback(() => {
    if (!storeId) return;
    api<Data>(`/knowledge?storeId=${storeId}&page=${page}&pageSize=25`).then(setData).catch((e: Error) => setError(e.message));
  }, [storeId, page]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      const msg = await fn();
      if (msg) setNotice(msg);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const sync = () =>
    run("sync", async () => {
      const r = await api<SyncAll>(`/stores/${storeId}/sync-all`, { method: "POST" });
      if (r.errors.length) setError(r.errors.join("\n"));
      return `Synced ${r.products} products, ${r.policies} policies, ${r.pages} pages${r.info ? " and store information" : ""}.`;
    });

  const upload = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const file = (form.elements.namedItem("file") as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("File is larger than 3 MB.");
    run("upload", async () => {
      const r = await api<{ sections: number }>("/knowledge/files", {
        method: "POST",
        json: { storeId, title: file.name, data: await toBase64(file) },
      });
      form.reset();
      return `Added "${file.name}" (${r.sections} sections).`;
    });
  };

  const paste = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const title = (form.elements.namedItem("title") as HTMLInputElement).value;
    const text = (form.elements.namedItem("text") as HTMLTextAreaElement).value;
    run("paste", async () => {
      const r = await api<{ sections: number }>("/knowledge/files", { method: "POST", json: { storeId, title, text } });
      form.reset();
      return `Added "${title}" (${r.sections} sections).`;
    });
  };

  const remove = async (d: KnowledgeDoc) => {
    if (!(await confirm({ title: `Remove "${d.title}" from the bot's knowledge?`, confirmLabel: "Remove", danger: true }))) return;
    run(d.id, async () => {
      await api(`/knowledge/${d.id}`, { method: "DELETE" });
    });
  };

  const clearCache = () =>
    run("cache", async () => {
      const r = await api<{ deleted: number }>(`/knowledge/cache?storeId=${storeId}`, { method: "DELETE" });
      return `Cleared ${r.deleted} saved answers.`;
    });

  if (!stores.data) return <PageSkeleton />;
  if (stores.data.length === 0)
    return (
      <>
        <PageHeader title="Knowledge" />
        <p className="text-sm text-slate-600">Add a store on the Stores page first.</p>
      </>
    );

  return (
    <>
      <PageHeader title="Knowledge" sub="What the chatbot answers from, without calling the AI: store policies, pages and your files.">
        <select aria-label="Store" className="input w-56" value={storeId} onChange={(e) => { setStoreId(e.target.value); setPage(1); }}>
          {stores.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </PageHeader>
      <Alert msg={error || stores.error} />
      <Alert msg={notice} tone="ok" />

      {can("knowledge.create") && (
      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <section className="card space-y-3">
          <h2 className="font-medium">From Shopify</h2>
          <p className="text-sm text-slate-600">Products, store information, policies (refund, shipping, privacy, terms) and published pages. Also runs automatically every day.</p>
          <button className="btn-primary" onClick={sync} disabled={!!busy}>{busy === "sync" ? "Syncing…" : "Sync everything"}</button>
          <p className="text-xs text-slate-500">Needs the app permissions read_legal_policies and read_content.</p>
        </section>

        <form className="card space-y-3" onSubmit={upload}>
          <h2 className="font-medium">Upload a file</h2>
          <p className="text-sm text-slate-600">PDF, TXT, Markdown, CSV or HTML, up to 3 MB. Scanned PDFs have no text and can&apos;t be read.</p>
          <input name="file" type="file" required accept=".pdf,.txt,.md,.csv,.html,.htm,.json" className="block w-full text-sm" aria-label="File" />
          <button className="btn-primary" disabled={!!busy}>{busy === "upload" ? "Uploading…" : "Upload"}</button>
        </form>

        <form className="card space-y-3" onSubmit={paste}>
          <h2 className="font-medium">Paste text</h2>
          <input name="title" className="input" required maxLength={200} placeholder="Title, e.g. Size guide" aria-label="Title" />
          <textarea name="text" className="input" required minLength={20} rows={4} placeholder="Paste any store information here" aria-label="Text" />
          <button className="btn-primary" disabled={!!busy}>{busy === "paste" ? "Saving…" : "Add"}</button>
        </form>
      </div>
      )}

      {!data ? (
        <PageSkeleton />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-500">
              {data.total} documents · {data.cachedAnswers} saved answers
            </p>
            {can("knowledge.delete") && (
              <button className="btn-ghost" onClick={clearCache} disabled={!!busy || !data.cachedAnswers}>
                {busy === "cache" ? "Clearing…" : "Clear saved answers"}
              </button>
            )}
          </div>
          {data.docs.length === 0 ? (
            <p className="text-sm text-slate-600">Nothing yet. Sync from Shopify or upload a file.</p>
          ) : (
            <div className="card divide-y divide-slate-100 p-0">
              {data.docs.map((d) => (
                <div key={d.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="mr-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{KIND[d.kind]}</span>
                      <span className="font-medium">{d.title}</span>
                      <span className="ml-2 text-xs text-slate-500">
                        {d.sections} sections · updated {new Date(d.updatedAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      {d.url && <a className="btn-ghost" href={d.url} target="_blank" rel="noreferrer">Open</a>}
                      <button className="btn-ghost" onClick={() => setOpenId(openId === d.id ? "" : d.id)} aria-expanded={openId === d.id}>
                        {openId === d.id ? "Hide" : "View"}
                      </button>
                      {can("knowledge.delete") && <button className="btn-ghost !text-red-700" onClick={() => remove(d)} disabled={!!busy}>Remove</button>}
                    </div>
                  </div>
                  {openId === d.id && <Sections id={d.id} />}
                </div>
              ))}
            </div>
          )}
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          <p className="mt-3 text-xs text-slate-500">Synced items are replaced on the next sync. Removing a synced item lasts until you sync again.</p>
        </>
      )}
    </>
  );
}

function Sections({ id }: { id: string }) {
  const doc = useLoad(useCallback(() => api<{ chunks: { id: string; text: string }[] }>(`/knowledge/${id}`), [id]));
  if (doc.error) return <Alert msg={doc.error} />;
  if (!doc.data) return <div className="skeleton mt-3 h-24" />;
  return (
    <ol className="mt-3 space-y-2">
      {doc.data.chunks.map((c, i) => (
        <li key={c.id} className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
          <span className="mr-2 text-xs text-slate-400">{i + 1}</span>
          {c.text}
        </li>
      ))}
    </ol>
  );
}
