import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Dashboard = dynamic(() => import("@/features/Dashboard"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Dashboard />;
}
