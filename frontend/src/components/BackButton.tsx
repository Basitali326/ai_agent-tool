"use client";
// The one back button of the portal. The layout shows it above every page, so pages never add their own.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { canOpen } from "@/lib/access";
import { useAuth } from "@/lib/useAuth";

type Target = [href: string, label: string];
const HOME: Target = ["/dashboard", "Dashboard"];

/** Pages that go back to somewhere other than the Dashboard. */
const PARENTS: [match: RegExp, target: Target][] = [
  [/^\/content\/./, ["/content", "Products"]],
  [/^\/content$/, ["/stores", "Stores"]],
  [/^\/preorders\/./, ["/preorders", "Pre-orders"]],
];

export default function BackButton() {
  const path = usePathname();
  const { user } = useAuth();
  if (!user || path === HOME[0]) return null;
  const parents = PARENTS.filter(([match]) => match.test(path)).map(([, target]) => target);
  // The first place this user's role can open; none means no button.
  const target = [...parents, HOME].find(([href]) => canOpen(user, href));
  if (!target) return null;
  return (
    <Link href={target[0]} className="btn-ghost mb-5 px-3 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
      <span aria-hidden="true">←</span> Back to {target[1]}
    </Link>
  );
}
