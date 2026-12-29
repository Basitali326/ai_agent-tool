// Short messages for the whole portal. Call them from anywhere, no hook needed:
//   toast.ok("Saved.");
//   toast.error((e as Error).message);
// <Toaster /> in the root layout draws them. Use a toast for the result of something the user did;
// a page or list that can't load keeps its message on the page (Alert).
export type Toast = { id: number; tone: "ok" | "error"; text: string };

const MAX = 4;
let nextId = 1;
let list: Toast[] = [];
const listeners = new Set<() => void>();

function set(next: Toast[]) {
  list = next;
  listeners.forEach((l) => l());
}

function show(tone: Toast["tone"], text: string) {
  if (!text) return;
  // The same message again replaces the old one, so it starts its time again instead of piling up.
  set([...list.filter((t) => t.tone !== tone || t.text !== text), { id: nextId++, tone, text }].slice(-MAX));
}

export const toast = {
  ok: (text: string) => show("ok", text),
  error: (text: string) => show("error", text),
};

export const dismissToast = (id: number) => set(list.filter((t) => t.id !== id));

const NONE: Toast[] = [];
export const toastStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  get: () => list,
  getServer: () => NONE,
};
