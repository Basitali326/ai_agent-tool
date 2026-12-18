import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Users = dynamic(() => import("@/features/Users"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Users />;
}
