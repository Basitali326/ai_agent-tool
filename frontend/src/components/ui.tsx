"use client";
import { useCallback, useEffect, useState } from "react";

export const PageSkeleton = () => (
  <div className="space-y-4">
    <div className="skeleton h-8 w-48" />
    <div className="skeleton h-40 w-full" />
    <div className="skeleton h-40 w-full" />
  </div>
);

export function PageHeader({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{title}</h1>
        {sub && <p className="text-sm text-slate-500">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function Alert({ msg, tone = "error" }: { msg: string; tone?: "error" | "ok" }) {
  if (!msg) return null;
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`mb-4 rounded-lg p-3 text-sm ${tone === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
      {msg}
    </p>
  );
}

const TONES: Record<string, string> = {
  PENDING: "bg-amber-100 text-amber-800",
  APPROVED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-slate-200 text-slate-700",
  GENERATING: "bg-blue-100 text-blue-800",
  FAILED: "bg-red-100 text-red-800",
};
export const Badge = ({ s }: { s: string }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[s] ?? "bg-slate-100 text-slate-700"}`}>{s}</span>
);

/** Loads data once and exposes reload; errors surface as a message. */
export function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => fn().then(setData).catch((e: Error) => setError(e.message)), [fn]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, reload, setData };
}

export const REACTIONS = [
  ["love", "❤️", "Love it"],
  ["like", "👍", "Helpful"],
  ["meh", "😐", "Okay"],
  ["dislike", "👎", "Not helpful"],
] as const;

/** Shopper emoji reactions, e.g. ❤️ 3 · 👍 5. */
export function ReactionSummary({ r, empty }: { r?: Partial<Record<string, number>>; empty?: string }) {
  const parts = REACTIONS.filter(([k]) => r?.[k]);
  if (!parts.length) return empty ? <span className="text-xs text-slate-400">{empty}</span> : null;
  return (
    <span className="inline-flex flex-wrap gap-2 text-xs text-slate-700" aria-label="Shopper reactions">
      {parts.map(([k, e, label]) => (
        <span key={k} title={label} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5">
          <span aria-hidden="true">{e}</span>
          <span className="sr-only">{label}</span>
          {r?.[k]}
        </span>
      ))}
    </span>
  );
}

/** The value, updated only after it has stopped changing for `ms` (search boxes). */
export function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
