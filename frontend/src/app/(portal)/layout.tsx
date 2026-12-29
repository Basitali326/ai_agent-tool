import { Suspense } from "react";
import dynamic from "next/dynamic";
import { AuthProvider } from "@/lib/useAuth";
import QueryProvider from "@/lib/query";
import { ConfirmProvider } from "@/components/ConfirmDialog";
import { RejectProvider } from "@/components/media/RejectDialog";
import { PageSkeleton } from "@/components/ui";
import AccessGate from "@/components/AccessGate";
import BackButton from "@/components/BackButton";

const Sidebar = dynamic(() => import("@/components/Sidebar"), { loading: () => <aside className="hidden w-60 bg-side md:block" /> });

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <QueryProvider>
        <ConfirmProvider>
          <RejectProvider>
          <div className="min-h-screen md:flex">
            <Sidebar />
            <main className="min-w-0 flex-1 overflow-x-hidden px-4 py-6 md:px-9 md:py-8">
              <Suspense fallback={<PageSkeleton />}>
                <AccessGate>
                  <BackButton />
                  {children}
                </AccessGate>
              </Suspense>
            </main>
          </div>
          </RejectProvider>
        </ConfirmProvider>
      </QueryProvider>
    </AuthProvider>
  );
}
