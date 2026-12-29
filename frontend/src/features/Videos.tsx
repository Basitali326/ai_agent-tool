"use client";
import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useVideoOn } from "@/lib/media";
import { useCan } from "@/lib/useAuth";
import type { Asset, Product } from "@/lib/types";
import { PageHeader } from "@/components/ui";
import StoreProductPicker from "@/components/StoreProductPicker";
import MediaLibrary from "@/components/MediaLibrary";
import MediaUpload from "@/components/MediaUpload";
import SourceTabs from "@/components/SourceTabs";

export default function Videos() {
  const [sel, setSel] = useState<{ storeId: string; product: Product | null }>({ storeId: "", product: null });
  const can = useCan();
  const canUpload = can("media.upload");
  const videoOn = useVideoOn();
  const canGenerate = can("media.generate") && videoOn;
  const [picked, setTab] = useState<"upload" | "ai">("upload");
  // Only the ways of adding media this role has.
  const tab = canUpload && canGenerate ? picked : canUpload ? "upload" : "ai";
  const [prompt, setPrompt] = useState("");
  const [title, setTitle] = useState("");
  const [seconds, setSeconds] = useState("8");
  const [size, setSize] = useState("720x1280");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const onPick = useCallback((v: typeof sel) => setSel(v), []);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (!sel.product) return;
    setBusy(true);
    try {
      await api<Asset>("/generate/video", { method: "POST", json: { storeId: sel.storeId, productId: sel.product.id, prompt, title: title.trim(), seconds, size } });
      toast.ok("The video is being made. It shows below when it is ready (a few minutes).");
      setPrompt("");
      setTitle("");
      setRefresh((r) => r + 1);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Video studio" sub="Your video library per product. Approved videos show on the Shopify product and in the chat." />
      <div className="card mb-8 space-y-5">
        <StoreProductPicker onChange={onPick} />
        <div>
          {canUpload && canGenerate && <SourceTabs value={tab} onChange={setTab} />}
          {!canUpload && !canGenerate ? (
            <p className="text-sm text-slate-500">You can view videos here but not add them.</p>
          ) : tab === "upload" ? (
            <>
              <MediaUpload kind="VIDEO" storeId={sel.storeId} productId={sel.product?.id} onDone={() => setRefresh((r) => r + 1)} />
              {!videoOn && <p className="mt-3 text-xs text-slate-500">Making videos with AI is switched off for now.</p>}
            </>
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
      {sel.storeId && <MediaLibrary kind="VIDEO" storeId={sel.storeId} productId={sel.product?.id} refresh={refresh} />}
    </>
  );
}
