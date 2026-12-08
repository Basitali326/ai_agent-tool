import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Images = dynamic(() => import("@/features/Images"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Images />;
}
