import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Needs = dynamic(() => import("@/features/Needs"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Needs />;
}
