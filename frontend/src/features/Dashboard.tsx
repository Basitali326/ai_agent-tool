"use client";
import { useCallback } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";

type Stats = { stores: number; products: number; pending: number; approved: number; generating: number; examples: number; activeModel: string | null };

export default function Dashboard() {
  const { data, error } = useLoad(useCallback(() => api<Stats>("/dashboard"), []));
  if (error) return <Alert msg={error} />;
  if (!data) return <PageSkeleton />;
  const tiles: [string, number | string, string][] = [
    ["Stores", data.stores, "/stores"],
    ["Products synced", data.products, "/stores"],
    ["Awaiting approval", data.pending, "/approvals"],
    ["Published", data.approved, "/approvals"],
    ["Videos generating", data.generating, "/videos"],
    ["Training examples", data.examples, "/training"],
  ];
  return (
    <>
      <PageHeader title="Dashboard" sub="Overview of your AI content across all stores" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map(([label, value, href]) => (
          <Link key={label} href={href} className="card hover:border-slate-400">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-1 text-3xl font-semibold">{value}</p>
          </Link>
        ))}
      </div>
      <div className="card mt-6">
        <p className="text-sm text-slate-500">Active fine-tuned model</p>
        <p className="mt-1 font-mono text-sm">{data.activeModel ?? "None yet"}</p>
      </div>
    </>
  );
}
