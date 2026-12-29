"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCan } from "@/lib/useAuth";
import type { Chatbot as Bot, ChatMsg, Design, Product, Store } from "@/lib/types";
import { Alert, PageHeader, PageSkeleton, useLoad } from "@/components/ui";
import ChatWindow from "@/components/ChatWindow";
import DesignControls from "@/components/DesignControls";
import WidgetMock from "@/components/WidgetMock";
import QuestionsEditor from "@/components/QuestionsEditor";
import { useConfirm } from "@/components/ConfirmDialog";

export default function Chatbot() {
  const can = useCan();
  const confirm = useConfirm();
  const stores = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  const [storeId, setStoreId] = useState("");
  const [bot, setBot] = useState<Bot | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [side, setSide] = useState<"look" | "test">("look");
  const [mockLang, setMockLang] = useState<"en" | "ar">("en");

  useEffect(() => {
    if (!storeId && stores.data?.[0]) setStoreId(stores.data[0].id);
  }, [stores.data, storeId]);

  useEffect(() => {
    if (!storeId) return;
    setBot(null);
    setLoadError("");
    api<Bot>(`/chatbot/store/${storeId}`).then(setBot).catch((e: Error) => setLoadError(e.message));
    api<Product[]>(`/stores/${storeId}/products`).then(setProducts).catch(() => setProducts([]));
  }, [storeId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!bot) return;
    setSaving(true);
    try {
      const { enabled, name, greeting, color, instructions, origins, design } = bot;
      const saved = await api<Bot>(`/chatbot/store/${storeId}`, { method: "PUT", json: { enabled, name, greeting, color, instructions, origins, design } });
      setBot({ ...bot, ...saved });
      toast.ok("Settings saved.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function rotate() {
    if (!(await confirm({ title: "Create a new key?", body: "The old embed code stops working.", confirmLabel: "Create key", danger: true }))) return;
    try {
      const r = await api<Bot>(`/chatbot/store/${storeId}/rotate-key`, { method: "POST" });
      setBot((b) => (b ? { ...b, publicKey: r.publicKey } : b));
      toast.ok("New key created. Copy the code again and replace it in your theme.");
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  if (!stores.data) return <PageSkeleton />;
  if (stores.data.length === 0)
    return (
      <>
        <PageHeader title="Chatbot" />
        <p className="text-sm text-slate-600">Add a store on the Stores page first.</p>
      </>
    );

  const set = <K extends keyof Bot>(k: K, v: Bot[K]) => setBot((b) => (b ? { ...b, [k]: v } : b));
  const setDesign = <K extends keyof Design>(k: K, v: Design[K]) => setBot((b) => (b ? { ...b, design: { ...b.design, [k]: v } } : b));
  const snippet = bot ? `<script src="${bot.widgetSrc}" data-key="${bot.publicKey}" defer></script>` : "";

  return (
    <>
      <PageHeader title="Chatbot" sub="Shopper assistant for your storefront. Test it here before turning it on.">
        <select aria-label="Store" className="input w-56" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
          {stores.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </PageHeader>
      <Alert msg={loadError || stores.error} />

      {!bot ? (
        <PageSkeleton />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            <form className="card space-y-4" onSubmit={save}>
              <label className="flex items-center gap-3 text-sm font-medium">
                <input type="checkbox" className="size-4" checked={bot.enabled} onChange={(e) => set("enabled", e.target.checked)} />
                Show the chatbot on the storefront
              </label>
              <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                <div>
                  <label htmlFor="bn" className="label">Name</label>
                  <input id="bn" className="input" maxLength={40} required value={bot.name} onChange={(e) => set("name", e.target.value)} />
                </div>
                <div>
                  <label htmlFor="bc" className="label">Brand colour</label>
                  <input id="bc" type="color" className="input h-[38px] p-1" value={bot.color} onChange={(e) => set("color", e.target.value)} />
                </div>
              </div>
              <div>
                <label htmlFor="bg" className="label">Greeting</label>
                <input id="bg" className="input" maxLength={300} required value={bot.greeting} onChange={(e) => set("greeting", e.target.value)} />
              </div>
              <div>
                <label htmlFor="bi" className="label">Extra instructions</label>
                <textarea
                  id="bi"
                  rows={4}
                  className="input"
                  maxLength={4000}
                  placeholder="Free delivery in the UAE over AED 300. Returns within 14 days. Always reply in a warm tone."
                  value={bot.instructions}
                  onChange={(e) => set("instructions", e.target.value)}
                />
                <p className="mt-1 text-xs text-slate-500">Store policies and tone. Q&amp;A from Training is used automatically.</p>
              </div>
              <div>
                <label htmlFor="bo" className="label">Store domains</label>
                <input id="bo" className="input" placeholder="https://www.yourstore.com" value={bot.origins} onChange={(e) => set("origins", e.target.value)} />
                <p className="mt-1 text-xs text-slate-500">
                  https://{bot.shopDomain} is always allowed. Add your custom domain(s), comma separated.
                </p>
              </div>
              <details className="rounded-lg border border-slate-200 p-4" open>
                <summary className="cursor-pointer text-sm font-semibold">Chat design</summary>
                <div className="mt-4">
                  <DesignControls d={bot.design} set={setDesign} />
                </div>
              </details>
              <div className="sticky bottom-0 -mx-5 -mb-5 flex items-center gap-3 rounded-b-xl border-t border-slate-200 bg-white/95 px-5 py-3 backdrop-blur">
                {can("chatbot.edit") ? (
                  <>
                    <button className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save settings"}</button>
                    <span className="text-xs text-slate-500">Design changes show on the store within a few minutes of saving.</span>
                  </>
                ) : (
                  <span className="text-xs text-slate-500">View only: your role can&apos;t change chatbot settings.</span>
                )}
              </div>
            </form>

            <section className="card space-y-3">
              <h2 className="font-semibold">Default chat questions</h2>
              <p className="text-sm text-slate-600">Shown on products that have no questions of their own. Add product-specific ones on the Products page.</p>
              <QuestionsEditor storeId={storeId} />
            </section>

            <section className="card space-y-3">
              <h2 className="font-semibold">Install on your store</h2>
              <p className="text-sm text-slate-600">
                Shopify admin → Online Store → Themes → Edit code → <code>theme.liquid</code>, paste this just before <code>&lt;/body&gt;</code>:
              </p>
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{snippet}</pre>
              <div className="flex gap-2">
                <button type="button" className="btn-ghost" onClick={() => navigator.clipboard.writeText(snippet).then(() => toast.ok("Code copied."), () => toast.error("Could not copy. Select the code and copy it by hand."))}>
                  Copy code
                </button>
                {can("chatbot.edit") && <button type="button" className="btn-ghost" onClick={rotate}>New key</button>}
              </div>
              {bot.widgetSrc.includes("localhost") && (
                <p className="text-xs text-amber-700">
                  The API runs on localhost, so your live store can&apos;t reach it yet. Set PUBLIC_API_URL in backend/.env to the Azure URL or a tunnel.
                </p>
              )}
            </section>
          </div>

          <div className="space-y-3 xl:sticky xl:top-8 xl:self-start">
            <div role="tablist" aria-label="Preview" className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
              {([["look", "Design preview"], ["test", "Test the chat"]] as const).map(([k, l]) => (
                <button key={k} role="tab" type="button" aria-selected={side === k} onClick={() => setSide(k)}
                  className={`rounded-md px-4 py-1.5 text-sm font-medium ${side === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}>{l}</button>
              ))}
            </div>
            {side === "look" ? (
              <>
                {bot.design.arabic && (
                  <div className="flex gap-2 text-xs">
                    {(["en", "ar"] as const).map((l) => (
                      <button key={l} type="button" onClick={() => setMockLang(l)} aria-pressed={mockLang === l}
                        className={`rounded-full px-3 py-1 ${mockLang === l ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"}`}>{l === "en" ? "English" : "Arabic"}</button>
                    ))}
                  </div>
                )}
                <WidgetMock design={bot.design} color={bot.color} name={bot.name} greeting={bot.greeting} lang={bot.design.arabic ? mockLang : "en"} />
              </>
            ) : (
              <Preview key={storeId} bot={bot} products={products} />
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Preview({ bot, products }: { bot: Bot; products: Product[] }) {
  const canTest = useCan()("chatbot.test");
  const [productId, setProductId] = useState("");
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [conversationId, setConversationId] = useState<string>();
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState("");

  function reset(pid: string) {
    setProductId(pid);
    setMessages([]);
    setConversationId(undefined);
    setError("");
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if (!message || typing) return;
    setText("");
    setError("");
    setMessages((m) => [...m, { role: "user", content: message }]);
    setTyping(true);
    try {
      const r = await api<{ conversationId: string; messageId: string; reply: string; cards: ChatMsg["cards"]; model: string }>(
        `/chatbot/store/${bot.storeId}/preview`,
        { method: "POST", json: { message, conversationId, productId: productId || undefined } },
      );
      setConversationId(r.conversationId);
      setMessages((m) => [...m, { id: r.messageId, role: "assistant", content: r.reply, cards: r.cards }]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setTyping(false);
    }
  }

  return (
    <aside className="space-y-3">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <label htmlFor="pp" className="label">Live preview: shopper is viewing</label>
          <select id="pp" className="input" value={productId} onChange={(e) => reset(e.target.value)}>
            <option value="">No product (home page)</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </div>
        <button type="button" className="btn-ghost" onClick={() => reset(productId)}>Restart</button>
      </div>
      <ChatWindow
        name={bot.name}
        color={bot.color}
        greeting={bot.greeting}
        messages={messages}
        typing={typing}
        shopDomain={bot.shopDomain}
        footer={
          <form onSubmit={send} className="flex border-t border-slate-200">
            <input
              aria-label="Message"
              className="flex-1 px-3 py-3 text-sm outline-none"
              placeholder={canTest ? "Ask like a shopper would" : "Your role can't test the chat"}
              disabled={!canTest}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button className="px-4 text-sm font-semibold" style={{ color: bot.color }} disabled={typing || !canTest}>Send</button>
          </form>
        }
      />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <p className="text-xs text-slate-500">Preview chats are saved under Conversations (source: preview). Unsaved settings like color show here right away.</p>
    </aside>
  );
}
