"use client";
// Super admin: create roles and pick, module by module, what each role can do.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Alert, PageHeader, PageSkeleton } from "@/components/ui";
import { useConfirm } from "@/components/ConfirmDialog";

type Role = { id: string; key: string; name: string; description: string; permissions: string[]; system: boolean; locked: boolean; users: number };
type Catalog = { key: string; label: string; group: string; actions: { key: string; label: string }[] }[];
type Draft = { name: string; description: string; permissions: string[] };

const NEW = "new";
const actionName = (perm: string) => perm.split(".")[1];

function Matrix({ catalog, value, onChange, locked }: { catalog: Catalog; value: Set<string>; onChange: (next: Set<string>) => void; locked: boolean }) {
  const groups = [...new Set(catalog.map((m) => m.group))];
  const set = (perms: string[], on: boolean) => {
    const next = new Set(value);
    for (const p of perms) {
      if (on) next.add(p);
      else next.delete(p);
    }
    // Any action on a module needs its "view"; removing "view" removes the rest.
    for (const m of catalog) {
      const view = `${m.key}.view`;
      const others = m.actions.filter((a) => a.key !== view).map((a) => a.key);
      if (perms.some((p) => others.includes(p)) && on && m.actions.some((a) => a.key === view)) next.add(view);
      if (perms.includes(view) && !on) for (const o of others) next.delete(o);
    }
    onChange(next);
  };

  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{g}</h3>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {catalog.filter((m) => m.group === g).map((m) => {
              const keys = m.actions.map((a) => a.key);
              const all = keys.every((k) => value.has(k));
              return (
                <div key={m.key} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start">
                  <label className="flex w-56 shrink-0 items-center gap-2 text-sm font-medium">
                    <input type="checkbox" disabled={locked} checked={all} onChange={(e) => set(keys, e.target.checked)} aria-label={`All of ${m.label}`} />
                    {m.label}
                  </label>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {m.actions.map((a) => (
                      <label key={a.key} className="flex items-center gap-1.5 text-sm text-slate-700" title={a.label}>
                        <input type="checkbox" disabled={locked} checked={value.has(a.key)} onChange={(e) => set([a.key], e.target.checked)} />
                        <span className="capitalize">{actionName(a.key)}</span>
                        <span className="sr-only">: {a.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export default function Roles() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<Role[]>("/roles") });
  const catalog = useQuery({ queryKey: ["permission-catalog"], queryFn: () => api<Catalog>("/auth/permissions"), staleTime: Infinity });
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState<Draft>({ name: "", description: "", permissions: [] });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ text: "", ok: false });

  const list = roles.data ?? [];
  const role = list.find((r) => r.id === selected);
  const all = useMemo(() => (catalog.data ?? []).flatMap((m) => m.actions.map((a) => a.key)), [catalog.data]);

  // Pick the first role once loaded, and load the chosen role into the form.
  useEffect(() => {
    if (!selected && list.length) setSelected(list[0].id);
  }, [list, selected]);
  useEffect(() => {
    if (selected === NEW) setDraft({ name: "", description: "", permissions: [] });
    else if (role) setDraft({ name: role.name, description: role.description, permissions: role.locked ? all : role.permissions });
    setMsg({ text: "", ok: false });
  }, [selected, role, all]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg({ text: "", ok: false });
    try {
      const saved = selected === NEW
        ? await api<Role>("/roles", { method: "POST", json: draft })
        : await api<Role>(`/roles/${selected}`, { method: "PATCH", json: draft });
      await qc.invalidateQueries({ queryKey: ["roles"] });
      setSelected(saved.id);
      setMsg({ text: "Saved. Users with this role get the change at once.", ok: true });
    } catch (err) {
      setMsg({ text: (err as Error).message, ok: false });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!role) return;
    const ok = await confirm({ title: `Delete the role "${role.name}"?`, body: "This can't be undone.", confirmLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await api(`/roles/${role.id}`, { method: "DELETE" });
      setSelected("");
      await qc.invalidateQueries({ queryKey: ["roles"] });
    } catch (err) {
      setMsg({ text: (err as Error).message, ok: false });
    }
  }

  if (roles.isLoading || catalog.isLoading) return <PageSkeleton />;
  const locked = !!role?.locked;
  const changed = selected === NEW || (role && (draft.name !== role.name || draft.description !== role.description || [...draft.permissions].sort().join() !== [...role.permissions].sort().join()));

  return (
    <div>
      <PageHeader title="Roles & permissions" sub="What each role can see and do. Users and roles are managed by the Super admin only.">
        <button className="btn-primary" onClick={() => setSelected(NEW)}>New role</button>
      </PageHeader>
      <Alert msg={roles.error?.message ?? catalog.error?.message ?? ""} />

      <div className="grid gap-5 lg:grid-cols-[16rem_1fr]">
        <nav aria-label="Roles" className="flex flex-col gap-1">
          {list.map((r) => (
            <button
              key={r.id}
              onClick={() => setSelected(r.id)}
              aria-current={selected === r.id ? "true" : undefined}
              className={`rounded-xl border px-3.5 py-2.5 text-left ${selected === r.id ? "border-slate-900 bg-white" : "border-transparent hover:bg-white"}`}
            >
              <span className="block text-sm font-medium">{r.name}</span>
              <span className="block text-xs text-slate-500">
                {r.locked ? "All permissions" : `${r.permissions.length} permissions`} · {r.users} user{r.users === 1 ? "" : "s"}
              </span>
            </button>
          ))}
          {selected === NEW && <span className="rounded-xl border border-slate-900 bg-white px-3.5 py-2.5 text-sm font-medium">New role</span>}
        </nav>

        {(role || selected === NEW) && (
          <form onSubmit={save} className="card space-y-5">
            <Alert msg={msg.text} tone={msg.ok ? "ok" : "error"} />
            {locked && (
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                The Super admin always has every permission, including users and roles. This role can&apos;t be changed, so you can never lock yourself out.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="r-name" className="label">Name</label>
                <input id="r-name" className="input" required minLength={2} maxLength={40} disabled={locked} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div>
                <label htmlFor="r-desc" className="label">Description</label>
                <input id="r-desc" className="input" maxLength={200} disabled={locked} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </div>
            </div>
            {!locked && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-slate-500">{draft.permissions.length} of {all.length} permissions</span>
                <button type="button" className="btn-ghost px-3 py-1" onClick={() => setDraft({ ...draft, permissions: all })}>Select all</button>
                <button type="button" className="btn-ghost px-3 py-1" onClick={() => setDraft({ ...draft, permissions: all.filter((p) => p.endsWith(".view")) })}>View only</button>
                <button type="button" className="btn-ghost px-3 py-1" onClick={() => setDraft({ ...draft, permissions: [] })}>Clear</button>
              </div>
            )}
            <Matrix catalog={catalog.data ?? []} locked={locked} value={new Set(draft.permissions)} onChange={(s) => setDraft({ ...draft, permissions: [...s] })} />
            {!locked && (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                <button className="btn-primary" disabled={busy || !changed}>{busy ? "Saving…" : selected === NEW ? "Create role" : "Save changes"}</button>
                {role && !role.system && (
                  <button type="button" className="btn-ghost text-red-700" disabled={role.users > 0} title={role.users ? "Move its users to another role first" : undefined} onClick={remove}>
                    Delete role
                  </button>
                )}
                {role?.system && <span className="text-xs text-slate-500">A default role: you can change it but not delete it.</span>}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
