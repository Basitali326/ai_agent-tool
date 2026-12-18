"use client";
import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import { Alert, Badge, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import Pagination from "@/components/Pagination";
import type { Paged } from "@/lib/types";

type Example = { id: string; question: string; answer: string };
type Job = { id: string; openaiJobId: string; baseModel: string; status: string; fineTunedModel: string | null; exampleCount: number; error: string | null; active: boolean; createdAt: string };

export default function Training() {
  const can = useCan();
  const [exPage, setExPage] = useState(1);
  const [jobPage, setJobPage] = useState(1);
  const examples = useLoad(useCallback(() => api<Paged<Example>>(`/training/examples?page=${exPage}&pageSize=20`), [exPage]));
  const jobs = useLoad(useCallback(() => api<Paged<Job>>(`/training/jobs?page=${jobPage}&pageSize=5`), [jobPage]));
  const [q, setQ] = useState("");
  const [a, setA] = useState("");
  const [test, setTest] = useState("");
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState({ text: "", ok: false });

  async function run(key: string, fn: () => Promise<string | void>) {
    setBusy(key);
    setMsg({ text: "", ok: false });
    try {
      const text = await fn();
      if (text) setMsg({ text, ok: true });
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setBusy("");
    }
  }

  if (!examples.data || !jobs.data) return <PageSkeleton />;

  return (
    <>
      <PageHeader title="Training" sub="Teach the model your brand's answers, then fine-tune it with OpenAI (minimum 10 examples)." />
      <Alert msg={msg.text || examples.error || jobs.error} tone={msg.ok ? "ok" : "error"} />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-4">
          <h2 className="font-semibold">Training examples ({examples.data.total})</h2>
          {can("training.edit") && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run("add", async () => {
                await api("/training/examples", { method: "POST", json: { question: q, answer: a } });
                setQ("");
                setA("");
                await examples.reload();
              });
            }}
          >
            <div>
              <label htmlFor="tq" className="label">Customer question</label>
              <input id="tq" className="input" required value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div>
              <label htmlFor="ta" className="label">Ideal answer</label>
              <textarea id="ta" rows={3} className="input" required value={a} onChange={(e) => setA(e.target.value)} />
            </div>
            <button className="btn-primary" disabled={busy === "add"}>Add example</button>
          </form>
          )}
          <ul className="max-h-96 divide-y overflow-y-auto">
            {examples.data.items.map((ex) => (
              <li key={ex.id} className="flex items-start justify-between gap-3 py-3">
                <div className="text-sm">
                  <p className="font-medium">{ex.question}</p>
                  <p className="text-slate-600">{ex.answer}</p>
                </div>
                {can("training.edit") && (
                <button
                  className="btn-ghost px-2 py-1 text-xs"
                  aria-label={`Delete example: ${ex.question}`}
                  onClick={() => run(`d${ex.id}`, async () => { await api(`/training/examples/${ex.id}`, { method: "DELETE" }); await examples.reload(); })}
                >
                  Delete
                </button>
                )}
              </li>
            ))}
          </ul>
          <Pagination page={examples.data.page} pageSize={examples.data.pageSize} total={examples.data.total} onPage={setExPage} />
        </section>

        <section className="space-y-6">
          <div className="card space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Fine-tuning jobs</h2>
              {can("training.run") && (
              <button
                className="btn-primary"
                disabled={busy === "train" || examples.data.total < 10}
                onClick={() => run("train", async () => { await api("/training/jobs", { method: "POST" }); await jobs.reload(); return "Training started. It usually takes 10–60 minutes."; })}
              >
                {busy === "train" ? "Starting…" : "Start training"}
              </button>
              )}
            </div>
            {jobs.data.total === 0 && <p className="text-sm text-slate-500">No jobs yet.</p>}
            {jobs.data.items.map((j) => (
              <div key={j.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <Badge s={j.status.toUpperCase()} />
                  {j.active && <span className="text-xs font-medium text-emerald-700">ACTIVE</span>}
                </div>
                <p className="mt-2 font-mono text-xs">{j.fineTunedModel ?? j.openaiJobId}</p>
                <p className="text-xs text-slate-500">{j.exampleCount} examples · {j.baseModel} · {new Date(j.createdAt).toLocaleString()}</p>
                {j.error && <p className="text-xs text-red-700">{j.error}</p>}
                {can("training.run") && (
                <div className="mt-2 flex gap-2">
                  <button className="btn-ghost px-2 py-1 text-xs" onClick={() => run(`r${j.id}`, async () => { await api(`/training/jobs/${j.id}/refresh`, { method: "POST" }); await jobs.reload(); })}>Refresh status</button>
                  {j.fineTunedModel && !j.active && (
                    <button className="btn-primary px-2 py-1 text-xs" onClick={() => run(`a${j.id}`, async () => { await api(`/training/jobs/${j.id}/activate`, { method: "POST" }); await jobs.reload(); return "Model activated."; })}>Activate</button>
                  )}
                </div>
                )}
              </div>
            ))}
            <Pagination page={jobs.data.page} pageSize={jobs.data.pageSize} total={jobs.data.total} onPage={setJobPage} />
          </div>

          {can("training.run") && (
          <form
            className="card space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run("test", async () => setReply((await api<{ reply: string }>("/training/test", { method: "POST", json: { message: test } })).reply));
            }}
          >
            <h2 className="font-semibold">Test the active model</h2>
            <label htmlFor="tt" className="label">Question</label>
            <input id="tt" className="input" required value={test} onChange={(e) => setTest(e.target.value)} />
            <button className="btn-ghost" disabled={busy === "test"}>{busy === "test" ? "Thinking…" : "Ask"}</button>
            {reply && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm">{reply}</p>}
          </form>
          )}
        </section>
      </div>
    </>
  );
}
