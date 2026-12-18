import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Roles = dynamic(() => import("@/features/Roles"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Roles />;
}
