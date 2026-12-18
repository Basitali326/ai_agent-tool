"use client";
// Shows a page only to users allowed to open it, and asks for a new password first
// when the Super admin set a temporary one.
import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/useAuth";
import { canOpen, firstPage } from "@/lib/access";
import { PageSkeleton } from "./ui";
import ChangePassword from "./ChangePassword";

export default function AccessGate({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const path = usePathname();
  const router = useRouter();
  const allowed = !!user && canOpen(user, path);
  const home = user ? firstPage(user) : null;

  // Landing on the dashboard (the default after sign in) without access: go to the first page you can open.
  useEffect(() => {
    if (user && !allowed && path === "/dashboard" && home) router.replace(home);
  }, [user, allowed, path, home, router]);

  if (loading || !user) return <PageSkeleton />;
  if (user.mustChangePassword) {
    return (
      <div className="mx-auto max-w-md pt-10">
        <h1 className="mb-1 text-2xl font-semibold">Choose your password</h1>
        <p className="mb-5 text-sm text-slate-500">You signed in with a temporary password. Pick your own to continue.</p>
        <div className="card"><ChangePassword /></div>
      </div>
    );
  }
  if (!allowed) {
    return (
      <div className="mx-auto max-w-md pt-16 text-center">
        <h1 className="mb-2 text-xl font-semibold">No access to this page</h1>
        <p className="mb-5 text-sm text-slate-500">
          Your role ({user.roleName}) doesn&apos;t include it. Ask the Super admin if you need it.
        </p>
        {home ? <Link href={home} className="btn-primary">Go to my pages</Link> : <button className="btn-ghost" onClick={logout}>Log out</button>}
      </div>
    );
  }
  return <>{children}</>;
}
