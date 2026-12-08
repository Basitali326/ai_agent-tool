"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { ChatMsg, Store } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import ChatWindow from "@/components/ChatWindow";

type Row = { id: string; storeName: string; source: string; messageCount: number; firstMessage: string; updatedAt: string };
type Detail = {
  id: string; source: string; createdAt: string; productTitle: string | null;
  store: { name: string; shopDomain: string }; messages: (ChatMsg & { id: string })[];
};

export default function Conversations() {
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [source, setSource] = useState("WIDGET");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [msg, setMsg] = useState({ text: "", ok: false });

  const loadRows = useCallback(() => {
    const q = new URLSearchParams({ ...(storeId && { storeId }), ...(source && { source }) });
    return api<Row[]>(`/chatbot/conversations?${q}`).then(setRows).catch((e: Error) => setMsg({ text: e.message, ok: false }));
  }, [storeId, source]);

  useEffect(() => {
    loadRows();
  }, [loadRows]);

  useEffect(() => {
    setDetail(null);
    if (openId) api<Detail>(`/chatbot/conversations/${openId}`).then(setDetail).catch((e: Error) => setMsg({ text: e.message, ok: false }));
  }, [openId]);

  async function rate(m: ChatMsg, rating: 1 | -1) {
    const next = m.rating === rating ? null : rating;
    await api(`/chatbot/messages/${m.id}/rate`, { method: "POST", json: { rating: next } });
    setDetail((d) => d && { ...d, messages: d.messages.map((x) => (x.id === m.id ? { ...x, rating: next } : x)) });
  }

  async function toTraining(m: ChatMsg) {
    const answer = prompt("Answer to save as a training example (edit to correct it):", m.content);
    if (answer === null) return;
    try {
      await api(`/chatbot/messages/${m.id}/to-training`, { method: "POST", json: { answer } });
      setMsg({ text: "Added to Training", ok: true });
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    }
  }

  async function remove() {
    if (!detail || !confirm("Delete this conversation?")) return;
    await api(`/chatbot/conversations/${detail.id}`, { method: "DELETE" });
    setOpenId("");
    loadRows();
  }

  if (!stores.data || !rows) return <PageSkeleton />;

  return (
    <>
      <PageHeader title="Conversations" sub="What shoppers ask your chatbot. Rate replies and turn good ones into training examples.">
        <div className="flex gap-2">
          <select aria-label="Store" className="input w-44" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            <option value="">All stores</option>
            {stores.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select aria-label="Source" className="input w-36" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="WIDGET">Shoppers</option>
            <option value="PREVIEW">Preview tests</option>
            <option value="">All</option>
          </select>
        </div>
      </PageHeader>
      <Alert msg={msg.text || stores.error} tone={msg.ok ? "ok" : "error"} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="card p-0">
          {rows.length === 0 ? (
            <p className="p-5 text-sm text-slate-600">No conversations yet.</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    onClick={() => setOpenId(r.id)}
                    className={`w-full px-5 py-3 text-left hover:bg-slate-50 ${openId === r.id ? "bg-slate-50" : ""}`}
                  >
                    <p className="truncate text-sm font-medium">{r.firstMessage || "(no messages)"}</p>
                    <p className="text-xs text-slate-500">
                      {r.storeName} · {r.messageCount} messages · {r.source === "PREVIEW" ? "preview · " : ""}
                      {new Date(r.updatedAt).toLocaleString()}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          {!openId ? (
            <p className="text-sm text-slate-500">Select a conversation.</p>
          ) : !detail ? (
            <div className="skeleton h-[520px]" />
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{detail.store.name}{detail.productTitle ? ` · viewing ${detail.productTitle}` : ""}</span>
                <button className="text-red-600 hover:underline" onClick={remove}>Delete</button>
              </div>
              <ChatWindow
                name={detail.store.name}
                color="#0f172a"
                messages={detail.messages}
                shopDomain={detail.store.shopDomain}
                renderActions={(m) => (
                  <div className="mb-2 flex gap-1 text-xs">
                    <button aria-label="Good reply" onClick={() => rate(m, 1)} className={`rounded px-2 py-0.5 ${m.rating === 1 ? "bg-emerald-100 text-emerald-800" : "text-slate-500 hover:bg-slate-200"}`}>Good</button>
                    <button aria-label="Bad reply" onClick={() => rate(m, -1)} className={`rounded px-2 py-0.5 ${m.rating === -1 ? "bg-red-100 text-red-800" : "text-slate-500 hover:bg-slate-200"}`}>Bad</button>
                    <button onClick={() => toTraining(m)} className="rounded px-2 py-0.5 text-slate-500 hover:bg-slate-200">Add to training</button>
                  </div>
                )}
              />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
