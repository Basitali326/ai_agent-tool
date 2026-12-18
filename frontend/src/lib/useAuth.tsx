"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";

export type User = {
  id: string;
  email: string;
  name: string;
  roleId: string;
  roleKey: string;
  roleName: string;
  isSuperAdmin: boolean;
  permissions: string[];
  mustChangePassword: boolean;
};
type Ctx = { user: User | null; loading: boolean; logout: () => Promise<void>; refresh: () => Promise<void> };

const AuthContext = createContext<Ctx>({ user: null, loading: true, logout: async () => {}, refresh: async () => {} });

const CHECK_EVERY_MS = 60_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  // Also picks up role changes made by the Super admin while this page is open.
  const check = useCallback(async () => {
    // api() redirects to /login on 401, so an expired session never leaves the UI usable.
    const r = await api<{ user: User }>("/auth/me");
    setUser(r.user);
  }, []);

  useEffect(() => {
    check().catch(() => {}).finally(() => setLoading(false));
    const t = setInterval(() => check().catch(() => {}), CHECK_EVERY_MS);
    const onFocus = () => check().catch(() => {});
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, [check]);

  const logout = useCallback(async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    router.replace("/login");
  }, [router]);

  return <AuthContext.Provider value={{ user, loading, logout, refresh: check }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

/**
 * `can("media.approve")` is true when the signed-in user has that permission (any of several when given more).
 * The API checks every request again; this only hides what the user can't use.
 */
export function useCan() {
  const { user } = useAuth();
  return useCallback(
    (...perms: string[]) => !!user && (user.isSuperAdmin || perms.some((p) => (user.permissions ?? []).includes(p))),
    [user],
  );
}
