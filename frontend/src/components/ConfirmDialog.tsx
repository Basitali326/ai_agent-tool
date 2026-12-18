"use client";
// One confirm dialog for the whole portal, instead of the browser's confirm():
//   const confirm = useConfirm();
//   if (!(await confirm({ title: "Delete this?", body: "It can't be undone.", danger: true }))) return;
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

type Ask = { title: string; body?: string; confirmLabel?: string; danger?: boolean };
type Open = Ask & { resolve: (ok: boolean) => void };

const Ctx = createContext<(ask: Ask) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(Ctx);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const ask = useCallback((a: Ask) => new Promise<boolean>((resolve) => setOpen({ ...a, resolve })), []);

  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal();
  }, [open]);

  const close = (ok: boolean) => {
    open?.resolve(ok);
    ref.current?.close();
    setOpen(null);
  };

  return (
    <Ctx.Provider value={ask}>
      {children}
      {open && (
        <dialog
          ref={ref}
          aria-labelledby="confirm-title"
          className="m-auto w-[min(92vw,26rem)] rounded-2xl p-0 shadow-xl backdrop:bg-slate-900/40"
          onCancel={(e) => {
            e.preventDefault();
            close(false);
          }}
        >
          <div className="space-y-2 p-5">
            <h2 id="confirm-title" className="text-base font-semibold">{open.title}</h2>
            {open.body && <p className="text-sm text-slate-600">{open.body}</p>}
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
            <button className="btn-ghost" onClick={() => close(false)}>Cancel</button>
            <button autoFocus className={open.danger ? "btn-danger" : "btn-primary"} onClick={() => close(true)}>
              {open.confirmLabel ?? "OK"}
            </button>
          </div>
        </dialog>
      )}
    </Ctx.Provider>
  );
}
