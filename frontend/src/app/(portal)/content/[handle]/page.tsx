import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const ContentProduct = dynamic(() => import("@/features/ContentProduct"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <ContentProduct />;
}
