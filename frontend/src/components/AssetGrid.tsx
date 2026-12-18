"use client";
import type { Asset } from "@/lib/types";
import { Badge, ReactionSummary } from "./ui";

export default function AssetGrid({ assets, actions }: { assets: Asset[]; actions?: (a: Asset) => React.ReactNode }) {
  if (assets.length === 0) return <p className="text-sm text-slate-500">Nothing here yet.</p>;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {assets.map((a) => (
        <div key={a.id} className="card space-y-3 p-3">
          <div className="aspect-square overflow-hidden rounded-lg bg-slate-100">
            {a.filePath ? (
              a.kind === "IMAGE" ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/assets/${a.id}/file`} alt={a.prompt} loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <video src={`/api/assets/${a.id}/file`} controls preload="none" className="h-full w-full object-cover" />
              )
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                {a.status === "GENERATING" || a.status === "QUEUED" ? `Generating… ${a.progress ? `${a.progress}%` : ""}` : a.error ?? "No file"}
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1">
              <Badge s={a.status} />
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{a.source === "UPLOAD" ? "Uploaded" : "AI"}</span>
            </span>
            <span className="text-xs text-slate-500">{new Date(a.createdAt).toLocaleDateString()}</span>
          </div>
          {(a.product || a.store) && <p className="text-xs text-slate-600">{a.store?.name} · {a.product?.title}</p>}
          {a.title && <p className="text-sm font-medium">{a.title}</p>}
          {a.prompt && a.prompt !== a.title && <p className="line-clamp-2 text-xs text-slate-500">{a.prompt}</p>}
          {a.status === "APPROVED" && <ReactionSummary r={a.reactions} empty="No shopper reactions yet" />}
          {actions?.(a)}
        </div>
      ))}
    </div>
  );
}
