import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Feedback = dynamic(() => import("@/features/Feedback"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Feedback />;
}
