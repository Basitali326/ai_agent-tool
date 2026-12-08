import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Training = dynamic(() => import("@/features/Training"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Training />;
}
