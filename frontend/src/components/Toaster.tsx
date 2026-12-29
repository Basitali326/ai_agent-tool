"use client";
// Draws the messages from lib/toast.ts. Mounted once, in the root layout.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { dismissToast, toastStore, type Toast } from "@/lib/toast";

const SHOW_MS = { ok: 5_000, error: 10_000 };

export default function Toaster() {
  const toasts = useSyncExternalStore(toastStore.subscribe, toastStore.get, toastStore.getServer);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const some = toasts.length > 0;

  useEffect(() => {
    const el = document.createElement("div");
    setHost(el);
    return () => el.remove();
  }, []);

  // An open dialog covers the page and blocks everything outside it, so the messages live inside
  // the top dialog while one is open, and move when a dialog opens or closes.
  useLayoutEffect(() => {
    if (!host || !some) return;
    const place = () => {
      const top = [...document.querySelectorAll("dialog:modal")].at(-1) ?? document.body;
      if (host.parentNode !== top) top.append(host);
    };
    place();
    const watch = new MutationObserver(place);
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    return () => watch.disconnect();
  }, [host, some]);

  if (!host || !some) return null;
  return createPortal(
    <ul aria-label="Messages" className="pointer-events-none fixed inset-x-0 top-4 z-50 mx-auto flex w-[min(92vw,26rem)] flex-col gap-2">
      {toasts.map((t) => <Item key={t.id} t={t} />)}
    </ul>,
    host,
  );
}

function Item({ t }: { t: Toast }) {
  const [held, setHeld] = useState(false);
  const left = useRef(SHOW_MS[t.tone]);
  const ok = t.tone === "ok";

  // Time stops while the pointer or the keyboard is on the message.
  useEffect(() => {
    if (held) return;
    const from = Date.now();
    const timer = setTimeout(() => dismissToast(t.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(1_500, left.current - (Date.now() - from));
    };
  }, [held, t.id]);

  return (
    <li
      className="toast-in pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 bg-white py-3 pl-3.5 pr-2 text-left text-sm text-slate-900 shadow-lg"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${ok ? "bg-emerald-600" : "bg-red-600"}`}>{ok ? "✓" : "!"}</span>
      <p role={ok ? "status" : "alert"} className="max-h-40 min-w-0 flex-1 overflow-y-auto whitespace-pre-line break-words">{t.text}</p>
      <button type="button" aria-label="Close message" className="-my-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-brand" onClick={() => dismissToast(t.id)}>✕</button>
    </li>
  );
}
