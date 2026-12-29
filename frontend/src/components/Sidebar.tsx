"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/useAuth";
import { canOpen } from "@/lib/access";
import { api } from "@/lib/api";
import ChangePassword from "./ChangePassword";

const ICONS = {
  home: "M3 11 12 4l9 7v9h-6v-6H9v6H3z",
  chat: "M4 5h16v11H9l-5 4z",
  box: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  spark: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6",
  folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5zM8 16l2.5-3 2 2.2L14 13.5l2.5 2.5",
  ai: "M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3M6 6h12v12H6zM10 10h4v4h-4z",
  bag: "M5 8h14l1 12H4zM9 8V6.5a3 3 0 0 1 6 0V8",
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3.5 6",
} as const;

type Item = { label: string; icon: keyof typeof ICONS; href?: string; children?: [href: string, label: string][] };

const NAV: Item[] = [
  { label: "Dashboard", icon: "home", href: "/dashboard" },
  { label: "Chatbot", icon: "chat", children: [["/chatbot", "Settings"], ["/conversations", "Conversations"], ["/knowledge", "Knowledge"], ["/feedback", "Feedback"]] },
  { label: "Pre-orders", icon: "bag", href: "/preorders" },
  { label: "Library", icon: "folder", href: "/library" },
  { label: "Catalog", icon: "box", children: [["/products", "Products"], ["/stores", "Stores"]] },
  { label: "Content", icon: "spark", children: [["/content", "Products"], ["/approvals", "Approvals"], ["/needs", "Needs"], ["/images", "Image studio"], ["/videos", "Video studio"]] },
  { label: "AI", icon: "ai", children: [["/training", "Training"], ["/ai-logs", "AI logs"]] },
  { label: "Team", icon: "users", children: [["/users", "Users"], ["/roles", "Roles & permissions"]] },
];

const Icon = ({ d, className = "h-[18px] w-[18px]" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 fill-none stroke-current ${className}`} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

const row = "flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors";

export default function Sidebar() {
  const path = usePathname();
  const { user, logout } = useAuth();
  // Only the pages this user's role can open.
  const nav = useMemo(
    () =>
      NAV.flatMap((item): Item[] => {
        if (!user) return [];
        if (item.href) return canOpen(user, item.href) ? [item] : [];
        const children = item.children!.filter(([h]) => canOpen(user, h));
        return children.length ? [{ ...item, children }] : [];
      }),
    [user],
  );
  const pwDialog = useRef<HTMLDialogElement>(null);
  const active = (href: string) => path === href || path.startsWith(href + "/");
  const current = nav.find((n) => n.children?.some(([h]) => active(h)))?.label;
  const [open, setOpen] = useState<Record<string, boolean>>(current ? { [current]: true } : {});
  const [mobile, setMobile] = useState(false);
  const newPreorders = useNewPreorders(!!user && canOpen(user, "/preorders"), path);

  // Open the group of the page you navigate to, and close the mobile drawer.
  useEffect(() => {
    if (current) setOpen((o) => (o[current] ? o : { ...o, [current]: true }));
    setMobile(false);
  }, [path, current]);

  return (
    <>
      <div className="flex items-center justify-between bg-side px-4 py-3 text-white md:hidden">
        <Brand />
        <button className="grid h-10 w-10 place-items-center rounded-lg hover:bg-white/10" aria-label="Open menu" aria-expanded={mobile} onClick={() => setMobile(true)}>
          <Icon d="M4 7h16M4 12h16M4 17h16" />
        </button>
      </div>
      {mobile && <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMobile(false)} />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col gap-5 overflow-y-auto bg-side px-3.5 py-5 text-[#d9cfdc] transition-transform md:sticky md:top-0 md:h-screen md:w-60 md:translate-x-0 ${mobile ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="px-2"><Brand /></div>
        <nav className="flex flex-1 flex-col gap-0.5" aria-label="Main">
          {nav.map((item) =>
            item.href ? (
              <Link
                key={item.label}
                href={item.href}
                prefetch
                aria-current={active(item.href) ? "page" : undefined}
                className={`${row} ${active(item.href) ? "bg-white/[.12] text-white" : "hover:bg-white/[.07]"}`}
              >
                <Icon d={ICONS[item.icon]} />
                {item.label}
                {item.href === "/preorders" && newPreorders > 0 && (
                  <span className="ml-auto rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-white">
                    {newPreorders}<span className="sr-only"> new</span>
                  </span>
                )}
              </Link>
            ) : (
              <div key={item.label}>
                <button
                  className={`${row} hover:bg-white/[.07] ${open[item.label] || current === item.label ? "text-white" : ""}`}
                  aria-expanded={!!open[item.label]}
                  onClick={() => setOpen((o) => ({ ...o, [item.label]: !o[item.label] }))}
                >
                  <Icon d={ICONS[item.icon]} />
                  {item.label}
                  <Icon d="M9 6l6 6-6 6" className={`ml-auto h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${open[item.label] ? "rotate-90" : ""}`} />
                </button>
                {open[item.label] && (
                  <div className="mb-1.5 ml-[19px] mt-0.5 flex flex-col gap-0.5 border-l border-white/15 pl-3">
                    {item.children!.map(([href, label]) => (
                      <Link
                        key={href}
                        href={href}
                        prefetch
                        aria-current={active(href) ? "page" : undefined}
                        className={`flex min-h-9 items-center rounded-lg px-2.5 text-[13.5px] ${active(href) ? "bg-white/[.12] text-white" : "text-[#c4b8c8] hover:bg-white/[.07]"}`}
                      >
                        {label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ),
          )}
        </nav>
        <div className="border-t border-white/10 px-2 pt-3">
          <p className="truncate text-sm text-white">{user?.email ?? "…"}</p>
          <p className="text-xs text-[#9a8b9e]">{user?.roleName ?? ""}</p>
          <div className="mt-2 flex gap-2">
            <button className="min-h-9 flex-1 rounded-lg border border-white/15 text-sm hover:bg-white/[.07]" onClick={() => pwDialog.current?.showModal()}>
              Password
            </button>
            <button className="min-h-9 flex-1 rounded-lg border border-white/15 text-sm hover:bg-white/[.07]" onClick={logout}>
              Log out
            </button>
          </div>
        </div>
      </aside>
      <dialog ref={pwDialog} aria-labelledby="pw-title" className="m-auto w-[min(92vw,24rem)] rounded-2xl p-0 shadow-xl backdrop:bg-slate-900/40">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h2 id="pw-title" className="font-semibold">Change password</h2>
          <button className="btn-ghost px-2 py-1" aria-label="Close" onClick={() => pwDialog.current?.close()}>✕</button>
        </div>
        <div className="p-5"><ChangePassword onDone={() => pwDialog.current?.close()} /></div>
      </dialog>
    </>
  );
}

/** Number of new pre-orders: checked on every page change, once a minute, and when one is handled. */
function useNewPreorders(on: boolean, path: string) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!on) return;
    const check = () => {
      if (!document.hidden) api<{ count: number }>("/preorders/new-count").then((r) => setCount(r.count)).catch(() => {});
    };
    check();
    const timer = setInterval(check, 60_000);
    window.addEventListener("preorders-changed", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("preorders-changed", check);
    };
  }, [on, path]);
  return count;
}

const Brand = () => (
  <div className="flex items-center gap-2.5 font-display text-[17px] font-semibold text-white">
    <span className="grid h-[30px] w-[30px] place-items-center rounded-lg bg-brand text-[15px]">Q</span>
    Qiyafa AI Studio
  </div>
);
