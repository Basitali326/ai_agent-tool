import { Suspense } from "react";
import dynamic from "next/dynamic";
import { AuthProvider } from "@/lib/useAuth";
import { PageSkeleton } from "@/components/ui";

const Sidebar = dynamic(() => import("@/components/Sidebar"), { loading: () => <aside className="w-60 border-r bg-white" /> });

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="flex-1 overflow-x-hidden p-8">
          <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
        </main>
      </div>
    </AuthProvider>
  );
}
