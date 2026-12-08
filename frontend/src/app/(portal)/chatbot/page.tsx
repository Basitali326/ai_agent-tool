import dynamic from "next/dynamic";
import { PageSkeleton } from "@/components/ui";

const Chatbot = dynamic(() => import("@/features/Chatbot"), { loading: () => <PageSkeleton /> });

export default function Page() {
  return <Chatbot />;
}
