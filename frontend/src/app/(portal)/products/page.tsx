import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Products = dynamic(() => import("@/features/Products"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Products />;
}
