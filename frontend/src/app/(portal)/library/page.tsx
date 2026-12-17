import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Library = dynamic(() => import("@/features/Library"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Library />;
}
