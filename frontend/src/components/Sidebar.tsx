"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/useAuth";

const NAV = [
  ["/dashboard", "Dashboard"],
  ["/stores", "Stores"],
  ["/products", "Products"],
  ["/images", "Images"],
  ["/videos", "Videos"],
  ["/chatbot", "Chatbot"],
  ["/conversations", "Conversations"],
  ["/feedback", "Feedback"],
  ["/training", "Training"],
  ["/approvals", "Approvals"],
] as const;

export default function Sidebar() {
  const path = usePathname();
  const { user, logout } = useAuth();
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white p-4">
      <div className="mb-6 px-2 text-lg font-semibold">AI Studio</div>
      <nav className="flex flex-1 flex-col gap-1">
        {NAV.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            prefetch
            aria-current={path.startsWith(href) ? "page" : undefined}
            className={`rounded-lg px-3 py-2 text-sm ${path.startsWith(href) ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <div className="border-t border-slate-200 pt-3">
        <p className="truncate px-2 text-xs text-slate-500">{user?.email ?? "…"}</p>
        <p className="px-2 pb-2 text-xs text-slate-400">Super admin</p>
        <button className="btn-ghost w-full" onClick={logout}>Log out</button>
      </div>
    </aside>
  );
}
