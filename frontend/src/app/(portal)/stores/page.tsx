import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Stores = dynamic(() => import("@/features/Stores"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Stores />;
}
