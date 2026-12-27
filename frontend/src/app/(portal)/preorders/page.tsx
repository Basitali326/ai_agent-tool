import { Suspense } from "react";
import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const PreOrders = dynamic(() => import("@/features/PreOrders"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PreOrders />
    </Suspense>
  );
}
