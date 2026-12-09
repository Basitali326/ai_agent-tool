import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const AiLogs = dynamic(() => import("@/features/AiLogs"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <AiLogs />;
}
