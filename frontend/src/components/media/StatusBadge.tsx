// The status pill used on every media item.
const TONES: Record<string, string> = {
  QUEUED: "bg-blue-50 text-blue-700",
  GENERATING: "bg-blue-100 text-blue-800",
  PENDING: "bg-amber-100 text-amber-800",
  APPROVED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-slate-200 text-slate-700",
  FAILED: "bg-red-100 text-red-800",
};
const LABELS: Record<string, string> = { QUEUED: "Queued", GENERATING: "Making", PENDING: "Waiting", APPROVED: "Approved", REJECTED: "Rejected", FAILED: "Failed" };

export default function StatusBadge({ s, className = "" }: { s: string; className?: string }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONES[s] ?? "bg-slate-100 text-slate-700"} ${className}`}>
      {LABELS[s] ?? s}
    </span>
  );
}
