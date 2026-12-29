"use client";
import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { Need } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton } from "@/components/ui";
import Pagination from "@/components/Pagination";
import MediaRequests from "@/components/media/MediaRequests";
import { useConfirm } from "@/components/ConfirmDialog";
import { filterNeeds, needCategories } from "@/lib/needs";

type Draft = Pick<Need, "label" | "labelAr" | "helpsWith" | "category" | "tasks" | "prompt" | "imagePrompt" | "videoPrompt" | "keywords" | "sortOrder" | "active"> & { code?: string };
const EMPTY: Draft = { code: "", label: "", labelAr: "", helpsWith: "", category: "", tasks: "", prompt: "", imagePrompt: "", videoPrompt: "", keywords: "", sortOrder: 1010, active: true };

function NeedForm({ initial, onSave, onCancel, busy }: { initial: Draft; onSave: (d: Draft) => void; onCancel?: () => void; busy: boolean }) {
  const [d, setD] = useState(initial);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const id = initial.label || "new";
  const isNew = initial.code === "";
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(d);
      }}
    >
      {isNew && (
        <div>
          <label htmlFor={`c-${id}`} className="label">Need ID (from the Functional Needs List, never changed later)</label>
          <input id={`c-${id}`} className="input" maxLength={60} placeholder="e.g. seated" value={d.code} onChange={(e) => set("code", e.target.value)} />
        </div>
      )}
      <div>
        <label htmlFor={`l-${id}`} className="label">Need</label>
        <input id={`l-${id}`} className="input" required minLength={2} maxLength={80} placeholder="Dressing while seated" value={d.label} onChange={(e) => set("label", e.target.value)} />
      </div>
      <div>
        <label htmlFor={`a-${id}`} className="label">Arabic name</label>
        <input id={`a-${id}`} dir="rtl" className="input" maxLength={80} value={d.labelAr} onChange={(e) => set("labelAr", e.target.value)} />
      </div>
      <div>
        <label htmlFor={`h-${id}`} className="label">User group</label>
        <input id={`h-${id}`} className="input" maxLength={200} placeholder="Wheelchair; Older; Carers" value={d.helpsWith} onChange={(e) => set("helpsWith", e.target.value)} />
      </div>
      <div>
        <label htmlFor={`f-${id}`} className="label">Body function</label>
        <input id={`f-${id}`} className="input" maxLength={120} placeholder="Mobility" value={d.category} onChange={(e) => set("category", e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`t-${id}`} className="label">Dressing task</label>
        <input id={`t-${id}`} className="input" maxLength={200} placeholder="Put on; Take off" value={d.tasks} onChange={(e) => set("tasks", e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`p-${id}`} className="label">What the clothing must achieve (design brief)</label>
        <textarea id={`p-${id}`} rows={3} className="input" maxLength={1500} value={d.prompt} onChange={(e) => set("prompt", e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`ip-${id}`} className="label">AI image prompt</label>
        <textarea id={`ip-${id}`} rows={5} className="input text-sm" maxLength={3000} value={d.imagePrompt} onChange={(e) => set("imagePrompt", e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`vp-${id}`} className="label">AI video prompt</label>
        <textarea id={`vp-${id}`} rows={5} className="input text-sm" maxLength={3000} value={d.videoPrompt} onChange={(e) => set("videoPrompt", e.target.value)} />
        <p className="mt-1 text-xs text-slate-500">
          Filled in for each product: <code>{"{product}"}</code> is its name, <code>{"{person}"}</code> the wearer (a woman, or a man for kanduras),
          and <code>{"{she}"}</code>, <code>{"{her}"}</code>, <code>{"{him}"}</code>, <code>{"{herself}"}</code> follow the wearer. Describe the disability literally, e.g. &ldquo;her right arm ends just below the elbow, with no right hand&rdquo;. Empty: a general prompt is built from the brief.
        </p>
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`k-${id}`} className="label">Words shoppers use (comma separated, English and Arabic): Noor matches these</label>
        <input id={`k-${id}`} className="input" maxLength={500} value={d.keywords} onChange={(e) => set("keywords", e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <label className="flex items-center gap-2 text-sm">
          Order
          <input type="number" min={0} max={10000} className="input w-24" value={d.sortOrder} onChange={(e) => set("sortOrder", Number(e.target.value) || 0)} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={d.active} onChange={(e) => set("active", e.target.checked)} />
          Active
        </label>
        <div className="ml-auto flex gap-2">
          {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>}
          <button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </form>
  );
}

const PAGE_SIZE = 20;

/** The need -> solution list. Each product can hold several images and videos per active need. */
export default function Needs() {
  const can = useCan();
  const qc = useQueryClient();
  const { data, error: loadError } = useQuery({ queryKey: ["needs"], queryFn: () => api<Need[]>("/needs") });
  const error = loadError?.message ?? "";
  const reload = useCallback(() => qc.invalidateQueries({ queryKey: ["needs"] }), [qc]);
  const confirm = useConfirm();
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: false });
  const [find, setFind] = useState("");
  const [category, setCategory] = useState("");

  async function save(id: string | null, d: Draft) {
    setBusy(true);
    setMsg({ text: "", ok: false });
    try {
      await api(id ? `/needs/${id}` : "/needs", { method: id ? "PATCH" : "POST", json: d });
      setEditing(null);
      setMsg({ text: "Saved", ok: true });
      await reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setBusy(false);
    }
  }

  async function remove(n: Need) {
    if (!(await confirm({ title: `Delete "${n.label}"?`, body: "Needs with media can't be deleted: switch them off instead.", confirmLabel: "Delete", danger: true }))) return;
    try {
      await api(`/needs/${n.id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    }
  }

  return (
    <>
      <PageHeader title="Needs" sub="Qiyafa Functional Needs List. Every product can hold several images and videos per need; the main approved one is what Noor shows when a shopper asks.">
        {can("needs.create") && <button className="btn-primary shrink-0" onClick={() => setEditing("new")}>Add need</button>}
      </PageHeader>
      <Alert msg={error || (msg.ok ? "" : msg.text)} />
      <Alert msg={msg.ok ? msg.text : ""} tone="ok" />
      <MediaRequests />
      {editing === "new" && (
        <div className="card mb-6">
          <NeedForm initial={EMPTY} busy={busy} onSave={(d) => save(null, d)} onCancel={() => setEditing(null)} />
        </div>
      )}
      {data && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input type="search" aria-label="Search needs" className="input max-w-72" placeholder="Search name, ID, user group…" value={find} onChange={(e) => { setFind(e.target.value); setPage(1); }} />
          <select aria-label="Body function" className="input w-auto" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
            <option value="">All body functions</option>
            {needCategories(data).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>

        </div>
      )}
      {!data ? (
        <PageSkeleton />
      ) : (
        <>
        <ul className="space-y-3">
          {filterNeeds(data, category, find).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((n) => (
            <li key={n.id} className={`card ${n.active ? "" : "opacity-60"}`}>
              {editing === n.id ? (
                <NeedForm initial={n} busy={busy} onSave={(d) => save(n.id, d)} onCancel={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-start gap-4">
                  <div className="min-w-56 flex-1">
                    <p className="font-medium">
                      {n.label} {n.labelAr && <span className="text-slate-500" dir="rtl">· {n.labelAr}</span>} {!n.active && <span className="text-xs text-slate-500">(off)</span>}
                    </p>
                    <p className="text-sm text-slate-600">{n.prompt}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      ID <code>{n.code}</code>{n.category && ` · ${n.category}`}{n.helpsWith && ` · For: ${n.helpsWith}`} · {n.media?.APPROVED ?? 0} approved · {n.media?.PENDING ?? 0} waiting
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {can("needs.edit") && <button className="btn-ghost" onClick={() => setEditing(n.id)}>Edit</button>}
                    {can("needs.delete") && <button className="btn-ghost text-red-700" onClick={() => remove(n)}>Delete</button>}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
        <Pagination page={page} pageSize={PAGE_SIZE} total={filterNeeds(data, category, find).length} onPage={(p) => { setPage(p); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
        </>
      )}
    </>
  );
}
