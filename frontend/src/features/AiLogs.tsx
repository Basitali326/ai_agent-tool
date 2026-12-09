"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Store } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";

type Row = {
  id: string; storeName: string; source: string; provider: string; model: string;
  ok: boolean; ms: number; error: string | null; prompt: string; createdAt: string;
};
type Data = { summary: { database: number; ok: number; failed: number }; rows: Row[]; page: number; pages: number; total: number };

export default function AiLogs() {
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    const q = new URLSearchParams({ ...(storeId && { storeId }), ...(status && { status }), page: String(page) });
    api<Data>(`/ai-logs?${q}`)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [storeId, status, page]);

  useEffect(() => {
    load();
  }, [load]);

  if (!stores.data || !data) return <PageSkeleton />;

  return (
    <>
      <PageHeader title="AI logs" sub="Every chatbot answer: from the database or the AI, how long it took, and any error.">
        <div className="flex gap-2">
          <select aria-label="Store" className="input w-40" value={storeId} onChange={(e) => { setStoreId(e.target.value); setPage(1); }}>
            <option value="">All stores</option>
            {stores.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select aria-label="Status" className="input w-32" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All</option>
            <option value="error">Errors</option>
            <option value="ok">Success</option>
          </select>
          <button className="btn-ghost" onClick={load} disabled={loading}>{loading ? "Loading…" : "Refresh"}</button>
        </div>
      </PageHeader>
      <Alert msg={error || stores.error} />

      <div className="mb-4 grid max-w-2xl grid-cols-3 gap-3">
        <div className="card p-4">
          <p className="text-xs text-slate-500">From database, last 24h</p>
          <p className="text-2xl font-semibold text-sky-700">{data.summary.database}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-slate-500">AI calls OK, last 24h</p>
          <p className="text-2xl font-semibold">{data.summary.ok}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-slate-500">Failed, last 24h</p>
          <p className={`text-2xl font-semibold ${data.summary.failed ? "text-red-600" : ""}`}>{data.summary.failed}</p>
        </div>
      </div>

      {data.rows.length === 0 ? (
        <p className="text-sm text-slate-600">Nothing yet. Send a message to the chatbot.</p>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">Time</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Model</th>
                <th className="px-4 py-2 font-medium">Time taken</th>
                <th className="px-4 py-2 font-medium">Store · source</th>
                <th className="px-4 py-2 font-medium">Message / error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-2 text-slate-600">{new Date(r.createdAt).toLocaleString()}</td>
                  <td className="px-4 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.provider === "database" ? "bg-sky-100 text-sky-800" : r.ok ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                      {r.provider === "database" ? "Database" : r.ok ? "AI OK" : "AI failed"}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">
                    {r.model}
                    <span className="block text-xs text-slate-500">{r.provider}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2">{(r.ms / 1000).toFixed(1)} s</td>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-600">
                    {r.storeName}
                    <span className="block text-xs text-slate-500">{r.source === "PREVIEW" ? "portal preview" : "storefront"}</span>
                  </td>
                  <td className="max-w-md px-4 py-2">
                    <p className="line-clamp-2 text-slate-700">{r.prompt}</p>
                    {r.error && <p className="mt-1 text-xs text-red-700">{r.error}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.total > 0 && (
        <nav className="mt-4 flex items-center justify-between gap-2" aria-label="AI logs pages">
          <p className="text-sm text-slate-500">
            {(data.page - 1) * 10 + 1}–{Math.min(data.page * 10, data.total)} of {data.total}
          </p>
          <div className="flex items-center gap-2">
            <button className="btn-ghost" onClick={() => setPage(data.page - 1)} disabled={loading || data.page <= 1}>Previous</button>
            <span className="text-sm text-slate-600">Page {data.page} of {data.pages}</span>
            <button className="btn-ghost" onClick={() => setPage(data.page + 1)} disabled={loading || data.page >= data.pages}>Next</button>
          </div>
        </nav>
      )}
    </>
  );
}
