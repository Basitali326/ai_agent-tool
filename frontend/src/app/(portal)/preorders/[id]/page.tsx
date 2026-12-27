import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const PreOrder = dynamic(() => import("@/features/PreOrder"), { loading: () => <PageSkeleton /> });

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PreOrder id={(await params).id} />;
}
