"use client";
import { useEffect, useRef } from "react";
import type { ChatCard, ChatMsg, PreOrderCard } from "@/lib/types";

/** Looks like the storefront widget; used for the live preview and conversation transcripts. */
export default function ChatWindow({
  name,
  color,
  greeting,
  messages,
  typing,
  shopDomain,
  footer,
  renderActions,
}: {
  name: string;
  color: string;
  greeting?: string;
  messages: ChatMsg[];
  typing?: boolean;
  shopDomain?: string;
  footer?: React.ReactNode;
  renderActions?: (m: ChatMsg) => React.ReactNode;
}) {
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [messages.length, typing]);

  return (
    <div className="flex h-[520px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg">
      <div className="px-4 py-3 text-[15px] font-semibold text-white" style={{ background: color }}>{name}</div>
      <div ref={log} className="flex-1 space-y-2 overflow-y-auto bg-slate-50 p-3" aria-live="polite">
        {greeting && <Bubble role="assistant" color={color}>{greeting}</Bubble>}
        {messages.map((m, i) => (
          <div key={m.id ?? i}>
            {m.cards?.map((c, j) =>
              c.type === "steps" ? (
                <ul key={j} className="mb-1 space-y-0.5 text-xs text-slate-500">
                  {c.items.map((s) => <li key={s}><span className="text-emerald-600">✓</span> {s}</li>)}
                </ul>
              ) : null,
            )}
            <Bubble role={m.role} color={color}>{withBold(m.content)}</Bubble>
            {m.cards?.map((c, j) => (c.type === "preorder" ? <PreOrderBox key={j} p={c} /> : null))}
            {!!m.cards?.some((c) => c.type === "product" || c.type === "media") && <Cards cards={m.cards} shopDomain={shopDomain} />}
            {renderActions && m.role === "assistant" && renderActions(m)}
          </div>
        ))}
        {typing && <Bubble role="assistant" color={color}><span className="animate-pulse">…</span></Bubble>}
      </div>
      {footer}
    </div>
  );
}

/** Shows **bold** as bold, like the storefront widget. */
function withBold(text: string) {
  return text.split(/\*\*([^*\n]+)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}

function Bubble({ role, color, children }: { role: string; color: string; children: React.ReactNode }) {
  const user = role === "user";
  return (
    <div
      className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm leading-relaxed ${user ? "ml-auto text-white" : "border border-slate-200 bg-white text-slate-900"}`}
      style={user ? { background: color } : undefined}
    >
      {children}
    </div>
  );
}

export function PreOrderBox({ p }: { p: PreOrderCard }) {
  const rows: [string, string | string[]][] = [
    ["For", p.forWhom], ["Needs", p.needs], ["Made for them", p.changes], ["Size", p.size], ["Price", p.price],
    ["Deliver to", [p.customerName, p.phone, p.email, p.area].filter(Boolean).join(" · ")],
  ];
  return (
    <div className="my-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <p className={`text-[11px] font-semibold uppercase tracking-wider ${p.status === "DRAFT" ? "text-brand" : "text-emerald-700"}`}>
        {p.status === "DRAFT" ? "Pre-order · waiting for confirm" : p.status === "REQUESTED" ? `Request sent · ${p.number}` : `${p.status.toLowerCase()} · ${p.number}`}
      </p>
      <p className="font-semibold">{p.productTitle}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.filter(([, v]) => v.length).map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-slate-500">{k}</dt>
            <dd>{Array.isArray(v) ? <ul className="list-disc pl-4">{v.map((x) => <li key={x}>{x}</li>)}</ul> : v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Cards({ cards, shopDomain }: { cards: ChatCard[]; shopDomain?: string }) {
  return (
    <div className="my-1 flex gap-2 overflow-x-auto pb-1">
      {cards.map((c, i) =>
        c.type === "steps" || c.type === "preorder" ? null : c.type === "product" ? (
          <a
            key={i}
            href={shopDomain ? `https://${shopDomain}/products/${c.handle}` : undefined}
            target="_blank"
            rel="noreferrer"
            className="w-36 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white text-xs"
          >
            {c.imageUrl ? <img src={c.imageUrl} alt={c.title} loading="lazy" className="h-28 w-full object-cover" /> : <div className="h-28 bg-slate-100" />}
            <div className="p-2">
              {c.title}
              {c.price && <span className="block text-slate-500">{c.price}</span>}
            </div>
          </a>
        ) : (
          <div key={i} className="w-36 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white text-xs">
            {c.kind === "VIDEO" ? (
              <video src={c.url} controls muted playsInline className="h-28 w-full bg-slate-100 object-cover" />
            ) : (
              <img src={c.url} alt={c.title ? `${c.productTitle}: ${c.title}` : c.productTitle} loading="lazy" className="h-28 w-full object-cover" />
            )}
            <div className="p-2">{c.title ?? c.productTitle}{c.ai && <span className="block text-slate-500">AI preview</span>}</div>
          </div>
        ),
      )}
    </div>
  );
}
