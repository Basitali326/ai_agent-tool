import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Knowledge = dynamic(() => import("@/features/Knowledge"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Knowledge />;
}
