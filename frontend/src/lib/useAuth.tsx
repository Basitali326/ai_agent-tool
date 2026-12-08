"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "./api";

type User = { id: string; email: string; role: string };
type Ctx = { user: User | null; loading: boolean; logout: () => Promise<void> };

const AuthContext = createContext<Ctx>({ user: null, loading: true, logout: async () => {} });

const CHECK_EVERY_MS = 60_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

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

  return <AuthContext.Provider value={{ user, loading, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
