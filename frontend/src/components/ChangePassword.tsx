"use client";
import { useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/useAuth";
import { Alert } from "./ui";

/** Change your own password. Signs out your other devices. */
export default function ChangePassword({ onDone }: { onDone?: () => void }) {
  const { refresh } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [msg, setMsg] = useState({ text: "", ok: false });
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (next !== again) return setMsg({ text: "The new passwords don't match.", ok: false });
    setBusy(true);
    setMsg({ text: "", ok: false });
    try {
      await api("/auth/password", { method: "POST", json: { current, next } });
      setCurrent("");
      setNext("");
      setAgain("");
      setMsg({ text: "Password changed.", ok: true });
      await refresh();
      onDone?.();
    } catch (err) {
      setMsg({ text: (err as Error).message, ok: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Alert msg={msg.text} tone={msg.ok ? "ok" : "error"} />
      <div>
        <label htmlFor="pw-current" className="label">Current password</label>
        <input id="pw-current" type="password" autoComplete="current-password" required className="input" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div>
        <label htmlFor="pw-new" className="label">New password (10+ characters)</label>
        <input id="pw-new" type="password" autoComplete="new-password" required minLength={10} className="input" value={next} onChange={(e) => setNext(e.target.value)} />
      </div>
      <div>
        <label htmlFor="pw-again" className="label">New password again</label>
        <input id="pw-again" type="password" autoComplete="new-password" required minLength={10} className="input" value={again} onChange={(e) => setAgain(e.target.value)} />
      </div>
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
    </form>
  );
}
