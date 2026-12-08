import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Videos = dynamic(() => import("@/features/Videos"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Videos />;
}
