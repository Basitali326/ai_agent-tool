import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Content = dynamic(() => import("@/features/Content"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Content />;
}
