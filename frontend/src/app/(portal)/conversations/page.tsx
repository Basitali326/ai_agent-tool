import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Conversations = dynamic(() => import("@/features/Conversations"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Conversations />;
}
