"use client";
import { useState } from "react";

/** Pages through a list that is already loaded in full. Spread `pager` into <Pagination />. */
export function usePaged<T>(items: T[], pageSize: number) {
  const [wanted, onPage] = useState(1);
  // Deleting the last item of the last page moves to the new last page.
  const page = Math.min(wanted, Math.max(1, Math.ceil(items.length / pageSize)));
  return { shown: items.slice((page - 1) * pageSize, page * pageSize), pager: { page, pageSize, total: items.length, onPage } };
}

/** Previous / next pager with a "Showing 1–24 of 120" summary. Hidden when everything fits on one page. */
export default function Pagination({
  page,
  pageSize,
  total,
  onPage,
  busy = false,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  /** Turns the buttons off while a page loads. */
  busy?: boolean;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return total ? <p className="mt-4 text-xs text-slate-500">{total} total</p> : null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  // Up to 5 page numbers around the current one.
  const start = Math.max(1, Math.min(page - 2, pages - 4));
  const nums = Array.from({ length: Math.min(5, pages) }, (_, i) => start + i);
  return (
    <nav aria-label="Pagination" className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-slate-500">
        Showing {from}–{to} of {total}
      </p>
      <div className="flex items-center gap-1">
        <button className="btn-ghost px-3" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        {nums.map((n) => (
          <button
            key={n}
            disabled={busy}
            aria-current={n === page ? "page" : undefined}
            className={`min-w-9 rounded-lg px-3 py-2 ${n === page ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
            onClick={() => onPage(n)}
          >
            {n}
          </button>
        ))}
        <button className="btn-ghost px-3" disabled={busy || page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </nav>
  );
}
