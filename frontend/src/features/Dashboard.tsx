"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Alert, PageSkeleton, useLoad } from "@/components/ui";

type Stats = {
  conversations: { week: number; prevWeek: number };
  published: { total: number; week: number; prevWeek: number };
  satisfaction: { week: number | null; prevWeek: number | null; votes: number };
  daily: { date: string; count: number }[];
};

const TZ = "Asia/Dubai";
const RANGES = [7, 14, 30] as const;

function greeting() {
  const h = Number(new Date().toLocaleString("en-GB", { hour: "numeric", hour12: false, timeZone: TZ }));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** "+18% vs last week" style change; null when there is nothing to compare. */
function pctChange(now: number, prev: number) {
  if (!prev) return null;
  const p = Math.round(((now - prev) / prev) * 100);
  return { text: `${p > 0 ? "+" : ""}${p}%`, up: p >= 0 };
}

export default function Dashboard() {
  const { data, error } = useLoad(useCallback(() => api<Stats>("/dashboard"), []));
  const [range, setRange] = useState<(typeof RANGES)[number]>(14);
  if (error) return <Alert msg={error} />;
  if (!data) return <PageSkeleton />;
  if (!data.daily) return <Alert msg="The dashboard needs the latest backend. Redeploy the backend and reload this page." />;

  const conv = pctChange(data.conversations.week, data.conversations.prevWeek);
  const sat = data.satisfaction;
  const satDiff = sat.week != null && sat.prevWeek != null ? sat.week - sat.prevWeek : null;
  const pubDiff = data.published.week - data.published.prevWeek;

  const tiles = [
    {
      label: "Conversations this week",
      value: data.conversations.week.toLocaleString(),
      change: conv && { text: `${conv.text} vs last week`, up: conv.up },
      href: "/conversations",
    },
    {
      label: "Published assets",
      value: data.published.total.toLocaleString(),
      change: { text: `${data.published.week} published this week`, up: pubDiff >= 0 },
      href: "/approvals",
    },
    {
      label: "Shopper satisfaction",
      value: sat.week == null ? "No votes" : `${sat.week}%`,
      change: satDiff == null ? (sat.votes ? { text: `${sat.votes} reactions this week`, up: true } : null) : { text: `${satDiff > 0 ? "+" : ""}${satDiff} pts vs last week`, up: satDiff >= 0 },
      href: "/feedback",
    },
  ];

  const series = data.daily.slice(-range);
  const total = series.reduce((a, d) => a + d.count, 0);
  const summary =
    conv == null ? `${data.conversations.week.toLocaleString()} chatbot conversations in the last 7 days.` : `Chatbot conversations are ${conv.up ? "up" : "down"} ${conv.text.replace(/^[+-]/, "")} this week.`;

  return (
    <div className="mx-auto max-w-[1240px]">
      <div className="mb-6">
        <h1 className="text-[clamp(24px,3vw,32px)] font-semibold leading-tight">{greeting()}</h1>
        <p className="mt-1 text-slate-500">{summary}</p>
      </div>

      <section className="mb-4 grid gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="card transition-colors hover:border-slate-400">
            <p className="text-[13px] text-slate-500">{t.label}</p>
            <p className="mt-1.5 font-display text-3xl font-semibold leading-tight">{t.value}</p>
            {t.change && <p className={`mt-1 text-[13px] font-medium ${t.change.up ? "text-emerald-700" : "text-red-700"}`}>{t.change.text}</p>}
          </Link>
        ))}
      </section>

      <section className="card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Chatbot conversations per day</h2>
            <p className="text-[13px] text-slate-500">{total.toLocaleString()} in the last {range} days</p>
          </div>
          <div className="flex rounded-lg border border-slate-200 p-0.5" role="group" aria-label="Date range">
            {RANGES.map((r) => (
              <button
                key={r}
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={`min-h-8 rounded-md px-3 text-sm ${range === r ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {r} days
              </button>
            ))}
          </div>
        </div>
        <LineChart data={series} />
      </section>
    </div>
  );
}

const fmtDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function LineChart({ data }: { data: { date: string; count: number }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = 300, L = 36, R = 12, T = 12, B = 26;
  const n = data.length;
  const peak = Math.max(4, ...data.map((d) => d.count));
  const step = Math.pow(10, Math.floor(Math.log10(peak / 4)));
  const max = Math.ceil(peak / 4 / step) * step * 4;
  const x = (i: number) => L + (i * (w - L - R)) / Math.max(1, n - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const pts = data.map((d, i) => `${x(i)},${y(d.count)}`).join(" ");
  const every = Math.ceil(n / 6);

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const left = e.currentTarget.getBoundingClientRect().left;
    const i = Math.round(((e.clientX - left) / (w - L - R)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  return (
    <div ref={ref} className="relative h-[300px]">
      {w > 0 && (
        <svg width={w} height={H} role="img" aria-label={`Conversations per day, ${fmtDay(data[0].date)} to ${fmtDay(data[n - 1].date)}`}>
          {[0, 1, 2, 3, 4].map((k) => {
            const v = (max / 4) * k;
            return (
              <g key={k}>
                <line x1={L} x2={w - R} y1={y(v)} y2={y(v)} stroke="#e6e4ea" />
                <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="#6b6772">{v}</text>
              </g>
            );
          })}
          {data.map((d, i) =>
            i % every === 0 || i === n - 1 ? (
              <text key={d.date} x={x(i)} y={H - 6} textAnchor="middle" fontSize={11} fill="#6b6772">{fmtDay(d.date)}</text>
            ) : null,
          )}
          <polygon points={`${L},${y(0)} ${pts} ${x(n - 1)},${y(0)}`} fill="#257de0" opacity={0.1} />
          <polyline points={pts} fill="none" stroke="#257de0" strokeWidth={2} strokeLinejoin="round" />
          {hover != null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="#6b6772" strokeDasharray="3 3" />
              <circle cx={x(hover)} cy={y(data[hover].count)} r={5} fill="#257de0" stroke="#fff" strokeWidth={2} />
            </>
          )}
          <rect x={L} y={0} width={Math.max(0, w - L - R)} height={H} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
      )}
      {hover != null && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-[115%] whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1.5 text-xs text-white"
          style={{ left: x(hover), top: y(data[hover].count) }}
        >
          {fmtDay(data[hover].date)}: {data[hover].count} conversation{data[hover].count === 1 ? "" : "s"}
        </div>
      )}
    </div>
  );
}
