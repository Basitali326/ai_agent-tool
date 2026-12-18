"use client";
import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import type { Need } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";

type Draft = Pick<Need, "label" | "labelAr" | "helpsWith" | "prompt" | "keywords" | "sortOrder" | "active">;
const EMPTY: Draft = { label: "", labelAr: "", helpsWith: "", prompt: "", keywords: "", sortOrder: 100, active: true };

function NeedForm({ initial, onSave, onCancel, busy }: { initial: Draft; onSave: (d: Draft) => void; onCancel?: () => void; busy: boolean }) {
  const [d, setD] = useState(initial);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const id = initial.label || "new";
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(d);
      }}
    >
      <div>
        <label htmlFor={`l-${id}`} className="label">Solution (shown to staff and shoppers)</label>
        <input id={`l-${id}`} className="input" required minLength={2} maxLength={80} placeholder="Hidden zipper" value={d.label} onChange={(e) => set("label", e.target.value)} />
      </div>
      <div>
        <label htmlFor={`a-${id}`} className="label">Arabic name</label>
        <input id={`a-${id}`} dir="rtl" className="input" maxLength={80} value={d.labelAr} onChange={(e) => set("labelAr", e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`h-${id}`} className="label">Helps with (the need)</label>
        <input id={`h-${id}`} className="input" maxLength={200} placeholder="Weak hands or grip" value={d.helpsWith} onChange={(e) => set("helpsWith", e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`p-${id}`} className="label">What the AI image/video must show</label>
        <textarea id={`p-${id}`} rows={2} className="input" maxLength={1000} value={d.prompt} onChange={(e) => set("prompt", e.target.value)} />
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

/** The need -> solution list. Each product gets one image and one video per active need. */
export default function Needs() {
  const { data, error, reload } = useLoad(useCallback(() => api<Need[]>("/needs"), []));
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: false });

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
    if (!confirm(`Delete "${n.label}"?`)) return;
    try {
      await api(`/needs/${n.id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    }
  }

  return (
    <>
      <PageHeader title="Needs" sub="Each need maps to a garment solution. Every product gets one image and one video per need, and Noor shows them when a shopper asks.">
        <button className="btn-primary shrink-0" onClick={() => setEditing("new")}>Add need</button>
      </PageHeader>
      <Alert msg={error || (msg.ok ? "" : msg.text)} />
      <Alert msg={msg.ok ? msg.text : ""} tone="ok" />
      {editing === "new" && (
        <div className="card mb-6">
          <NeedForm initial={EMPTY} busy={busy} onSave={(d) => save(null, d)} onCancel={() => setEditing(null)} />
        </div>
      )}
      {!data ? (
        <PageSkeleton />
      ) : (
        <ul className="space-y-3">
          {data.map((n) => (
            <li key={n.id} className={`card ${n.active ? "" : "opacity-60"}`}>
              {editing === n.id ? (
                <NeedForm initial={n} busy={busy} onSave={(d) => save(n.id, d)} onCancel={() => setEditing(null)} />
              ) : (
                <div className="flex flex-wrap items-start gap-4">
                  <div className="min-w-56 flex-1">
                    <p className="font-medium">
                      {n.label} {n.labelAr && <span className="text-slate-500" dir="rtl">· {n.labelAr}</span>} {!n.active && <span className="text-xs text-slate-500">(off)</span>}
                    </p>
                    <p className="text-sm text-slate-600">{n.helpsWith}</p>
                    <p className="mt-1 text-xs text-slate-500">Keyword code: <code>{n.code}</code> · {n.media?.APPROVED ?? 0} approved · {n.media?.PENDING ?? 0} waiting</p>
                  </div>
                  <div className="flex gap-2">
                    <button className="btn-ghost" onClick={() => setEditing(n.id)}>Edit</button>
                    <button className="btn-ghost text-red-700" onClick={() => remove(n)}>Delete</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
