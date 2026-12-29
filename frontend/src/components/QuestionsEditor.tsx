"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCan } from "@/lib/useAuth";
import type { Question } from "@/lib/types";

const MAX = 8;

/** Tap-to-ask questions for one product, or the store defaults when productId is empty. */
export default function QuestionsEditor({ storeId, productId, onCount }: { storeId: string; productId?: string; onCount?: (n: number) => void }) {
  const canEdit = useCan()("chatbot.edit");
  const [items, setItems] = useState<Question[] | null>(null);
  const [text, setText] = useState("");
  const [textAr, setTextAr] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const q = new URLSearchParams({ storeId, productId: productId ?? "" });
    try {
      const r = await api<Question[]>(`/questions?${q}`);
      setItems(r);
      setError("");
      onCount?.(r.length);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [storeId, productId, onCount]);
  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.ok(ok);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api("/questions", { method: "POST", json: { storeId, productId: productId ?? "", text, textAr } });
      setText("");
      setTextAr("");
    }, "Question added.");
  };

  const edit = (q: Question) => {
    const t = prompt("Question (English):", q.text);
    if (t === null) return;
    const ar = prompt("Question (Arabic, optional):", q.textAr);
    if (ar === null) return;
    run(() => api(`/questions/${q.id}`, { method: "PUT", json: { text: t, textAr: ar } }), "Question saved.");
  };

  const move = (i: number, dir: -1 | 1) => {
    if (!items) return;
    const ids = items.map((q) => q.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    run(() => api("/questions/reorder", { method: "POST", json: { ids } }), "Order saved.");
  };

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!items ? (
        <div className="skeleton h-16" />
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500">{productId ? "No questions for this product yet, so the store defaults are shown." : "No default questions yet."}</p>
      ) : (
        <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200">
          {items.map((q, i) => (
            <li key={q.id} className="flex items-center gap-3 px-3 py-2">
              <span className="w-5 text-xs text-slate-400">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{q.text}</p>
                {q.textAr && <p dir="rtl" className="truncate text-xs text-slate-500">{q.textAr}</p>}
              </div>
              <div className="flex shrink-0 gap-1">
                {canEdit && (
                <>
                <button type="button" className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-30" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`Move "${q.text}" up`}>↑</button>
                <button type="button" className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-30" disabled={busy || i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Move "${q.text}" down`}>↓</button>
                <button type="button" className="rounded px-2 py-1 text-xs text-slate-600 hover:bg-slate-100" disabled={busy} onClick={() => edit(q)}>Edit</button>
                <button type="button" className="rounded px-2 py-1 text-xs text-red-700 hover:bg-red-50" disabled={busy} onClick={() => run(() => api(`/questions/${q.id}`, { method: "DELETE" }), "Question removed.")}>Remove</button>
                </>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {canEdit && items && items.length < MAX && (
        <form onSubmit={add} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input aria-label="New question in English" className="input" required minLength={2} maxLength={120} placeholder="Can I wear it seated?" value={text} onChange={(e) => setText(e.target.value)} />
          <input aria-label="New question in Arabic (optional)" dir="rtl" className="input" maxLength={120} placeholder="بالعربية (اختياري)" value={textAr} onChange={(e) => setTextAr(e.target.value)} />
          <button className="btn-primary" disabled={busy}>Add question</button>
        </form>
      )}
      <p className="text-xs text-slate-500">Up to {MAX}. Shown as tap-to-ask buttons when the chat opens on {productId ? "this product" : "a product with no questions of its own"}.</p>
    </div>
  );
}
