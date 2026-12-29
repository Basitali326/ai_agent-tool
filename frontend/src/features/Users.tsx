"use client";
// Super admin: add users, give them a role, reset passwords, deactivate.
import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useAuth } from "@/lib/useAuth";
import { Alert, PageHeader, PageSkeleton } from "@/components/ui";
import Pagination, { usePaged } from "@/components/Pagination";
import { useConfirm } from "@/components/ConfirmDialog";

type RoleLite = { id: string; key: string; name: string };
type PortalUser = {
  id: string; email: string; name: string; active: boolean; mustChangePassword: boolean;
  lastLoginAt: string | null; createdAt: string; role: RoleLite;
};

const when = (d: string | null) => (d ? new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" }) : "Never");

/** A temporary password, shown once with a copy button. */
function PasswordNote({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
      <p className="font-medium text-amber-900">Temporary password for {email}</p>
      <p className="mt-1 text-amber-800">Shown only now. Send it to them privately; they choose their own password when they first sign in.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="rounded-lg bg-white px-3 py-2 font-mono text-base">{password}</code>
        <button
          className="btn-ghost"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(password);
              setCopied(true);
              toast.ok("Password copied.");
            } catch {
              toast.error("Could not copy. Select the password and copy it by hand.");
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
        <button className="btn-ghost" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

export default function Users() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const users = useQuery({ queryKey: ["users"], queryFn: () => api<PortalUser[]>("/users") });
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<(RoleLite & { users: number })[]>("/roles") });
  const [form, setForm] = useState({ email: "", name: "", roleId: "" });
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState("");
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);

  const reload = () => Promise.all([qc.invalidateQueries({ queryKey: ["users"] }), qc.invalidateQueries({ queryKey: ["roles"] })]);

  async function run(id: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(id);
    try {
      await fn();
      toast.ok(ok);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    await run("new", async () => {
      const r = await api<{ user: PortalUser; password: string }>("/users", { method: "POST", json: form });
      setSecret({ email: r.user.email, password: r.password });
      setForm({ email: "", name: "", roleId: "" });
      setAdding(false);
    }, "User added.");
  }

  async function toggleActive(u: PortalUser) {
    if (u.active) {
      const ok = await confirm({ title: `Deactivate ${u.email}?`, body: "They are signed out at once and can't sign in until you reactivate them.", confirmLabel: "Deactivate", danger: true });
      if (!ok) return;
    }
    await run(u.id, () => api(`/users/${u.id}`, { method: "PATCH", json: { active: !u.active } }), `${u.email} is ${u.active ? "deactivated" : "active again"}.`);
  }

  async function resetPassword(u: PortalUser) {
    const ok = await confirm({ title: `Reset the password of ${u.email}?`, body: "They are signed out and get a new temporary password from you.", confirmLabel: "Reset password" });
    if (!ok) return;
    await run(u.id, async () => {
      const r = await api<{ password: string }>(`/users/${u.id}/reset-password`, { method: "POST" });
      setSecret({ email: u.email, password: r.password });
    }, "Password reset.");
  }

  const { shown, pager } = usePaged(users.data ?? [], 20);

  if (users.isLoading || roles.isLoading) return <PageSkeleton />;
  const roleList = roles.data ?? [];

  return (
    <div>
      <PageHeader title="Users" sub="Who can sign in to the portal, and with which role.">
        <button className="btn-primary" onClick={() => setAdding((a) => !a)}>{adding ? "Cancel" : "Add user"}</button>
      </PageHeader>
      <Alert msg={users.error?.message ?? roles.error?.message ?? ""} />
      {secret && <PasswordNote {...secret} onClose={() => setSecret(null)} />}

      {adding && (
        <form onSubmit={add} className="card mb-5 grid gap-3 sm:grid-cols-[1fr_1fr_12rem_auto] sm:items-end">
          <div>
            <label htmlFor="u-email" className="label">Email</label>
            <input id="u-email" type="email" required className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <label htmlFor="u-name" className="label">Name</label>
            <input id="u-name" className="input" maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label htmlFor="u-role" className="label">Role</label>
            <select id="u-role" required className="input" value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
              <option value="">Pick a role</option>
              {roleList.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <button className="btn-primary" disabled={busy === "new"}>{busy === "new" ? "Adding…" : "Add"}</button>
          <p className="text-xs text-slate-500 sm:col-span-4">
            A temporary password is made for them and shown once. What each role can do: <Link href="/roles" className="underline">Roles &amp; permissions</Link>.
          </p>
        </form>
      )}

      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[44rem] text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Last sign in</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => {
              const self = u.id === me?.id;
              return (
                <tr key={u.id} className={`border-b border-slate-100 last:border-0 ${u.active ? "" : "text-slate-400"}`}>
                  <td className="px-4 py-3">
                    <p className="font-medium">{u.name || u.email}{self && <span className="ml-2 text-xs font-normal text-slate-500">(you)</span>}</p>
                    {u.name && <p className="text-xs text-slate-500">{u.email}</p>}
                  </td>
                  <td className="px-4 py-3">
                    <select
                      aria-label={`Role of ${u.email}`}
                      className="input w-44 py-1.5"
                      value={u.role.id}
                      disabled={self || busy === u.id}
                      title={self ? "You can't change your own role" : undefined}
                      onChange={(e) => run(u.id, () => api(`/users/${u.id}`, { method: "PATCH", json: { roleId: e.target.value } }), "Role changed. It applies at once.")}
                    >
                      {roleList.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{when(u.lastLoginAt)}</td>
                  <td className="px-4 py-3">
                    {!u.active ? "Deactivated" : u.mustChangePassword ? "Invited (temporary password)" : "Active"}
                  </td>
                  <td className="px-4 py-3">
                    {!self && (
                      <div className="flex justify-end gap-2">
                        <button className="btn-ghost px-3 py-1.5" disabled={busy === u.id || !u.active} onClick={() => resetPassword(u)}>Reset password</button>
                        <button className={`${u.active ? "btn-ghost text-red-700" : "btn-ghost"} px-3 py-1.5`} disabled={busy === u.id} onClick={() => toggleActive(u)}>
                          {u.active ? "Deactivate" : "Reactivate"}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination {...pager} />
    </div>
  );
}
