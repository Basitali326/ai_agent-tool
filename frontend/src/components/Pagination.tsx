"use client";

/** Previous / next pager with a "Showing 1–24 of 120" summary. Hidden when everything fits on one page. */
export default function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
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
        <button className="btn-ghost px-3" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        {nums.map((n) => (
          <button
            key={n}
            aria-current={n === page ? "page" : undefined}
            className={`min-w-9 rounded-lg px-3 py-2 ${n === page ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
            onClick={() => onPage(n)}
          >
            {n}
          </button>
        ))}
        <button className="btn-ghost px-3" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </nav>
  );
}
