"use client";
import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import type { Asset, Product } from "@/lib/types";
import { Alert, PageHeader } from "@/components/ui";
import StoreProductPicker from "@/components/StoreProductPicker";
import MediaLibrary from "@/components/MediaLibrary";
import MediaUpload from "@/components/MediaUpload";
import SourceTabs from "@/components/SourceTabs";

const POLL_MS = 10_000;

export default function Videos() {
  const [sel, setSel] = useState<{ storeId: string; product: Product | null }>({ storeId: "", product: null });
  const [tab, setTab] = useState<"upload" | "ai">("upload");
  const [prompt, setPrompt] = useState("");
  const [title, setTitle] = useState("");
  const [seconds, setSeconds] = useState("8");
  const [size, setSize] = useState("720x1280");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const onPick = useCallback((v: typeof sel) => setSel(v), []);

  // Poll the AI provider for videos still generating.
  const poll = useCallback((assets: Asset[], update: (a: Asset) => void) => {
    const generating = assets.filter((a) => a.status === "GENERATING");
    if (!generating.length) return;
    const t = setTimeout(async () => {
      const updated = await Promise.all(generating.map((a) => api<Asset>(`/generate/video/${a.id}/refresh`, { method: "POST" }).catch(() => a)));
      updated.forEach(update);
    }, POLL_MS);
    return () => clearTimeout(t);
  }, []);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (!sel.product) return;
    setBusy(true);
    setError("");
    try {
      const a = await api<Asset>("/generate/video", { method: "POST", json: { storeId: sel.storeId, productId: sel.product.id, prompt, seconds, size } });
      if (title.trim()) await api(`/assets/${a.id}`, { method: "PATCH", json: { title: title.trim() } });
      setPrompt("");
      setTitle("");
      setRefresh((r) => r + 1);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Video studio" sub="Your video library per product: upload how-to-wear clips or generate them with AI. Approved videos show on the Shopify product and in the chat." />
      <Alert msg={error} />
      <div className="card mb-8 space-y-5">
        <StoreProductPicker onChange={onPick} />
        <div>
          <SourceTabs value={tab} onChange={setTab} />
          {tab === "upload" ? (
            <MediaUpload kind="VIDEO" storeId={sel.storeId} productId={sel.product?.id} onDone={() => setRefresh((r) => r + 1)} />
          ) : (
            <form onSubmit={generate} className="space-y-4">
              <div>
                <label htmlFor="vprompt" className="label">Prompt</label>
                <textarea id="vprompt" rows={3} required className="input" placeholder="Model turns slowly showing the magnetic closures, soft daylight" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <div className="min-w-56 flex-1">
                  <label htmlFor="vtitle" className="label">Title shown in the chat</label>
                  <input id="vtitle" className="input" maxLength={80} placeholder="Styled for evening" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="secs" className="label">Length</label>
                  <select id="secs" className="input" value={seconds} onChange={(e) => setSeconds(e.target.value)}>
                    <option value="4">4 seconds</option>
                    <option value="8">8 seconds</option>
                    <option value="12">12 seconds</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="vsize" className="label">Format</label>
                  <select id="vsize" className="input" value={size} onChange={(e) => setSize(e.target.value)}>
                    <option value="720x1280">Vertical 720×1280</option>
                    <option value="1280x720">Horizontal 1280×720</option>
                  </select>
                </div>
                <button className="btn-primary ml-auto" disabled={busy || !sel.product}>{busy ? "Starting…" : "Generate video"}</button>
              </div>
              <p className="text-xs text-slate-500">AI video takes a few minutes; the library updates itself. For dressing instructions, real footage is more accurate than AI.</p>
            </form>
          )}
        </div>
      </div>
      {sel.storeId && <MediaLibrary kind="VIDEO" storeId={sel.storeId} productId={sel.product?.id} refresh={refresh} poll={poll} />}
    </>
  );
}
