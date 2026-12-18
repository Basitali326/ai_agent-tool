"use client";
// A media item tile: lazy preview, status, main star and a click target that opens the popup.
// Images load as they scroll into view; videos only load their first frame then.
import type { Asset } from "@/lib/types";
import { fileUrl, isMaking } from "@/lib/media";
import StatusBadge from "./StatusBadge";
import { useInView } from "./useInView";

export function MediaThumb({ a, progress }: { a: Asset; progress?: number }) {
  const { ref, seen } = useInView<HTMLDivElement>();
  let body: React.ReactNode;
  if (!a.filePath) {
    body = (
      <div className="grid h-full place-items-center p-2 text-center text-xs text-slate-500">
        {isMaking(a) ? (a.status === "QUEUED" ? "Queued…" : `Making…${progress ? ` ${progress}%` : ""}`) : a.error ?? "No file"}
      </div>
    );
  } else if (!seen) {
    body = null;
  } else if (a.kind === "VIDEO") {
    // "#t=0.1" shows a first frame instead of black; no controls here, the popup plays it.
    body = <video src={`${fileUrl(a)}#t=0.1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />;
  } else {
    body = <img src={fileUrl(a)} alt={a.title || a.prompt} loading="lazy" decoding="async" className="h-full w-full object-cover" />;
  }
  return (
    <div ref={ref} className="relative h-full w-full bg-slate-100">
      {body}
      {a.kind === "VIDEO" && a.filePath && (
        <span aria-hidden="true" className="absolute inset-0 m-auto grid h-8 w-8 place-items-center rounded-full bg-black/55 text-xs text-white">▶</span>
      )}
    </div>
  );
}

export default function MediaCard({
  a,
  progress,
  onOpen,
  children,
  className = "w-32",
}: {
  a: Asset;
  progress?: number;
  onOpen: (a: Asset) => void;
  /** Small buttons under the tile (Edit, Regenerate, Delete…). */
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => onOpen(a)}
        aria-label={`Open ${a.kind === "VIDEO" ? "video" : "image"}${a.keyword ? ` ${a.keyword}` : ""}`}
        className={`relative block aspect-square w-full overflow-hidden rounded-lg border text-left transition hover:border-slate-500 focus-visible:outline-2 focus-visible:outline-brand ${a.isMain ? "border-brand ring-2 ring-brand/30" : "border-slate-200"}`}
      >
        <MediaThumb a={a} progress={progress} />
        <span className="absolute left-1.5 top-1.5"><StatusBadge s={a.status} /></span>
        {a.isMain && <span className="absolute right-1.5 top-1.5 rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-white">★ Main</span>}
      </button>
      {a.keyword && <code className="mt-1 block truncate text-[10px] text-slate-500" title={a.keyword}>{a.keyword}</code>}
      {children && <div className="mt-1 flex flex-wrap gap-1">{children}</div>}
    </div>
  );
}

/** A small text button for the row under a MediaCard. */
export function CardButton({ children, danger, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return (
    <button type="button" className={`rounded px-1.5 py-0.5 text-[11px] font-medium hover:bg-slate-100 disabled:opacity-40 ${danger ? "text-red-700" : "text-slate-700"}`} {...rest}>
      {children}
    </button>
  );
}
