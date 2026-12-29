"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import { Alert } from "@/components/ui";

type MediaRequest = {
  id: string;
  words: string;
  count: number;
  lastAskedAt: string;
  product: { title: string; handle: string; imageUrl: string | null };
  need: { label: string } | null;
  /** Items for this piece and need being made or waiting in Approvals. */
  waiting: number;
  /** Shoppers already see an AI preview of it. */
  preview: boolean;
};

const SHORT = 5;

/** What shoppers asked Noor to see that has no approved image or video yet. Hidden while there is nothing. */
export default function MediaRequests() {
  const can = useCan();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["needs", "requests"], queryFn: () => api<MediaRequest[]>("/needs/requests") });
  const [all, setAll] = useState(false);
  const [error, setError] = useState("");
  if (!data?.length) return null;

  async function dismiss(r: MediaRequest) {
    setError("");
    try {
      await api(`/needs/requests/${r.id}/dismiss`, { method: "POST" });
      await qc.invalidateQueries({ queryKey: ["needs", "requests"] });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section aria-labelledby="asked-for" className="card mb-6">
      <h2 id="asked-for" className="font-medium">Shoppers asked for, nothing approved yet ({data.length})</h2>
      <p className="mb-3 text-sm text-slate-600">Noor had no approved image or video to show for these. Most asked first.</p>
      <Alert msg={error} />
      <ul className="divide-y divide-slate-200">
        {(all ? data : data.slice(0, SHORT)).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {r.product.imageUrl && <img src={r.product.imageUrl} alt="" className="h-12 w-12 rounded-md object-cover" />}
            <div className="min-w-56 flex-1">
              <p className="text-sm font-medium">{r.need?.label ?? "Not on the needs list"} · {r.product.title}</p>
              <p className="text-xs text-slate-500">
                {r.words && <>&ldquo;<bdi>{r.words}</bdi>&rdquo; · </>}asked {r.count === 1 ? "once" : `${r.count} times`} · last {new Date(r.lastAskedAt).toLocaleDateString()}
                {r.preview ? " · shoppers see an AI preview, waiting for your approval" : r.waiting > 0 && " · being made or waiting for approval"}
              </p>
            </div>
            <Link className="btn-ghost" href={r.waiting ? "/approvals" : `/content/${r.product.handle}`}>{r.waiting ? "Open Approvals" : "Open product"}</Link>
            {can("needs.edit") && (
              <button className="btn-ghost" aria-label={`Hide request: ${r.need?.label ?? r.words}, ${r.product.title}`} onClick={() => dismiss(r)}>Hide</button>
            )}
          </li>
        ))}
      </ul>
      {data.length > SHORT && (
        <button className="btn-ghost mt-3" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${data.length}`}</button>
      )}
    </section>
  );
}
