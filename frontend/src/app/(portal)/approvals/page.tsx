import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Approvals = dynamic(() => import("@/features/Approvals"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Approvals />;
}
