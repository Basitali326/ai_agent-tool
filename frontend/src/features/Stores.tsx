"use client";
import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import { useCan } from "@/lib/useAuth";
import type { Store } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import Pagination, { usePaged } from "@/components/Pagination";
import { useConfirm } from "@/components/ConfirmDialog";

export default function Stores() {
  const can = useCan();
  const confirm = useConfirm();
  const { data, error, reload } = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const empty = { name: "", shopDomain: "", token: "", clientId: "", clientSecret: "" };
  const [form, setForm] = useState(empty);
  const [mode, setMode] = useState<"client" | "token">("client");
  const [msg, setMsg] = useState({ text: "", ok: false });
  const [busy, setBusy] = useState<string>("");

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setMsg({ text: "", ok: false });
    try {
      setMsg({ text: await fn(), ok: true });
      await reload();
    } catch (e) {
      setMsg({ text: (e as Error).message, ok: false });
    } finally {
      setBusy("");
    }
  }

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    run("add", async () => {
      const { name, shopDomain, token, clientId, clientSecret } = form;
      await api("/stores", { method: "POST", json: mode === "token" ? { name, shopDomain, token } : { name, shopDomain, clientId, clientSecret } });
      setForm(empty);
      return "Store connected.";
    });
  };

  const { shown, pager } = usePaged(data ?? [], 10);

  if (error) return <Alert msg={error} />;
  if (!data) return <PageSkeleton />;

  return (
    <>
      <PageHeader title="Stores" sub="Connect any number of Shopify stores" />
      <Alert msg={msg.text} tone={msg.ok ? "ok" : "error"} />

      {can("stores.create") && (
      <form onSubmit={add} className="card mb-6 space-y-4">
        <div className="flex gap-2 text-sm" role="radiogroup" aria-label="Connection type">
          {([["client", "Client ID + secret (Dev Dashboard app)"], ["token", "Admin API token (older custom app)"]] as const).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={mode === v}
              onClick={() => setMode(v)}
              className={`rounded-lg border px-3 py-1.5 ${mode === v ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="s-name" className="label">Name</label>
            <input id="s-name" className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label htmlFor="s-domain" className="label">Shop domain</label>
            <input id="s-domain" className="input" placeholder="mystore.myshopify.com" required value={form.shopDomain} onChange={(e) => setForm({ ...form, shopDomain: e.target.value })} />
          </div>
          {mode === "client" ? (
            <>
              <div>
                <label htmlFor="s-cid" className="label">Client ID</label>
                <input id="s-cid" className="input" required autoComplete="off" spellCheck={false} value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} />
              </div>
              <div>
                <label htmlFor="s-cs" className="label">Client secret</label>
                <input id="s-cs" type="password" className="input" placeholder="shpss_…" required autoComplete="new-password" data-1p-ignore data-lpignore="true" value={form.clientSecret} onChange={(e) => setForm({ ...form, clientSecret: e.target.value })} />
              </div>
            </>
          ) : (
            <div className="md:col-span-2">
              <label htmlFor="s-token" className="label">Admin API access token</label>
              <input id="s-token" type="password" className="input" placeholder="shpat_…" required autoComplete="new-password" data-1p-ignore data-lpignore="true" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} />
            </div>
          )}
        </div>
        <p className="text-xs text-slate-500">
          {mode === "client"
            ? "dev.shopify.com → Apps → Create app → new version with scopes read_products, write_products, write_files → Release → Install app on this store → Settings: copy Client ID and secret. The store must be in the same organization as the app. Tokens are refreshed automatically."
            : "Store admin → Settings → Apps and sales channels → Develop apps → your app → API credentials → Admin API access token (shpat_…)."}
        </p>
        <button className="btn-primary" disabled={busy === "add"}>{busy === "add" ? "Connecting…" : "Connect store"}</button>
      </form>
      )}

      <div className="space-y-3">
        {data.length === 0 && <p className="text-sm text-slate-500">No stores connected yet.</p>}
        {shown.map((s) => (
          <div key={s.id} className="card flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">{s.name}</p>
              <p className="text-sm text-slate-500">
                {s.shopDomain} · {s.clientId ? "client credentials" : "access token"} · {s._count.products} products · {s.lastSyncAt ? `synced ${new Date(s.lastSyncAt).toLocaleString()}` : "never synced"}
              </p>
            </div>
            <div className="flex gap-2">
              {can("stores.edit") && (
              <>
              <button className="btn-ghost" disabled={!!busy} onClick={() => run(`t${s.id}`, async () => `Connected to "${(await api<{ shopName: string }>(`/stores/${s.id}/test`, { method: "POST" })).shopName}".`)}>
                {busy === `t${s.id}` ? "Testing…" : "Test"}
              </button>
              <button className="btn-ghost" disabled={!!busy} onClick={() => run(`s${s.id}`, async () => `Synced ${(await api<{ synced: number }>(`/stores/${s.id}/sync`, { method: "POST" })).synced} products.`)}>
                {busy === `s${s.id}` ? "Syncing…" : "Sync products"}
              </button>
              </>
              )}
              {can("stores.delete") && (
              <button
                className="btn-danger"
                disabled={!!busy}
                onClick={async () => (await confirm({ title: `Remove ${s.name}?`, body: "Its generated assets are deleted from the portal (not from Shopify).", confirmLabel: "Remove", danger: true })) && run(`d${s.id}`, async () => (await api(`/stores/${s.id}`, { method: "DELETE" }), "Store removed."))}
              >
                Remove
              </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <Pagination {...pager} />
    </>
  );
}
