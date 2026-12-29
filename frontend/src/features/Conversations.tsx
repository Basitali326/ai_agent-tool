"use client";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCan } from "@/lib/useAuth";
import type { ChatMsg, Paged, Store } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, ReactionSummary, useLoad } from "@/components/ui";
import ChatWindow from "@/components/ChatWindow";
import Pagination from "@/components/Pagination";
import { useConfirm } from "@/components/ConfirmDialog";

type Row = { id: string; storeName: string; source: string; messageCount: number; firstMessage: string; updatedAt: string };
type Detail = {
  id: string; source: string; createdAt: string; productTitle: string | null;
  store: { name: string; shopDomain: string }; messages: (ChatMsg & { id: string })[];
};

export default function Conversations() {
  const can = useCan();
  const confirm = useConfirm();
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [source, setSource] = useState("WIDGET");
  const params = useSearchParams();
  const [rows, setRows] = useState<Paged<Row> | null>(null);
  const [openId, setOpenId] = useState(params.get("open") ?? "");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [storeId, source, query]);

  const loadRows = useCallback(() => {
    const q = new URLSearchParams({ page: String(page), pageSize: "20", ...(storeId && { storeId }), ...(source && { source }), ...(query && { q: query }) });
    return api<Paged<Row>>(`/chatbot/conversations?${q}`).then((r) => (setRows(r), setError(""))).catch((e: Error) => setError(e.message));
  }, [storeId, source, query, page]);

  useEffect(() => {
    loadRows();
  }, [loadRows]);

  useEffect(() => {
    setDetail(null);
    if (openId) api<Detail>(`/chatbot/conversations/${openId}`).then(setDetail).catch((e: Error) => setError(e.message));
  }, [openId]);

  async function rate(m: ChatMsg, rating: 1 | -1) {
    const next = m.rating === rating ? null : rating;
    try {
      await api(`/chatbot/messages/${m.id}/rate`, { method: "POST", json: { rating: next } });
      setDetail((d) => d && { ...d, messages: d.messages.map((x) => (x.id === m.id ? { ...x, rating: next } : x)) });
      toast.ok(next ? "Rating saved." : "Rating removed.");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function toTraining(m: ChatMsg) {
    const answer = prompt("Answer to save as a training example (edit to correct it):", m.content);
    if (answer === null) return;
    try {
      await api(`/chatbot/messages/${m.id}/to-training`, { method: "POST", json: { answer } });
      toast.ok("Added to Training.");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function remove() {
    if (!detail || !(await confirm({ title: "Delete this conversation?", confirmLabel: "Delete", danger: true }))) return;
    try {
      await api(`/chatbot/conversations/${detail.id}`, { method: "DELETE" });
      toast.ok("Conversation deleted.");
      setOpenId("");
      loadRows();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (!stores.data || !rows) return <PageSkeleton />;

  return (
    <>
      <PageHeader title="Conversations" sub="What shoppers ask your chatbot. Rate replies and turn good ones into training examples.">
        <div className="flex gap-2">
          <input type="search" aria-label="Search messages" className="input w-48" placeholder="Search messages" value={search} onChange={(e) => setSearch(e.target.value)} />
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
      <Alert msg={error || stores.error} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div>
        <div className="card p-0">
          {rows.items.length === 0 ? (
            <p className="p-5 text-sm text-slate-600">{query ? "No conversations match your search." : "No conversations yet."}</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {rows.items.map((r) => (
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
        <Pagination page={rows.page} pageSize={rows.pageSize} total={rows.total} onPage={setPage} />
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
                {can("conversations.delete") && <button className="text-red-600 hover:underline" onClick={remove}>Delete</button>}
              </div>
              <ChatWindow
                name={detail.store.name}
                color="#0f172a"
                messages={detail.messages}
                shopDomain={detail.store.shopDomain}
                renderActions={(m) => (
                  <div className="mb-2 flex flex-wrap items-center gap-1 text-xs">
                    <ReactionSummary r={m.reactions} />
                    {can("conversations.edit") && (
                    <>
                    <button aria-label="Good reply" onClick={() => rate(m, 1)} className={`rounded px-2 py-0.5 ${m.rating === 1 ? "bg-emerald-100 text-emerald-800" : "text-slate-500 hover:bg-slate-200"}`}>Good</button>
                    <button aria-label="Bad reply" onClick={() => rate(m, -1)} className={`rounded px-2 py-0.5 ${m.rating === -1 ? "bg-red-100 text-red-800" : "text-slate-500 hover:bg-slate-200"}`}>Bad</button>
                    <button onClick={() => toTraining(m)} className="rounded px-2 py-0.5 text-slate-500 hover:bg-slate-200">Add to training</button>
                    </>
                    )}
                    <span className="sr-only">Good and Bad are your own ratings; emoji are the shopper&apos;s.</span>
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
