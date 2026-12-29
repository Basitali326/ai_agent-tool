"use client";
import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useCan } from "@/lib/useAuth";
import type { Asset, Product } from "@/lib/types";
import { PageHeader } from "@/components/ui";
import StoreProductPicker from "@/components/StoreProductPicker";
import MediaLibrary from "@/components/MediaLibrary";
import MediaUpload from "@/components/MediaUpload";
import SourceTabs from "@/components/SourceTabs";

export default function Images() {
  const [sel, setSel] = useState<{ storeId: string; product: Product | null }>({ storeId: "", product: null });
  const can = useCan();
  const canUpload = can("media.upload");
  const canGenerate = can("media.generate");
  const [picked, setTab] = useState<"upload" | "ai">(useSearchParams().get("tab") === "ai" ? "ai" : "upload"); // ?tab=ai from the Content page
  // Only the ways of adding media this role has.
  const tab = canUpload && canGenerate ? picked : canUpload ? "upload" : "ai";
  const [prompt, setPrompt] = useState("");
  const [title, setTitle] = useState("");
  const [size, setSize] = useState("1024x1024");
  const [useProductImage, setUseProductImage] = useState(true);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const onPick = useCallback((v: typeof sel) => setSel(v), []);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (!sel.product) return;
    setBusy(true);
    try {
      await api<Asset>("/generate/image", { method: "POST", json: { storeId: sel.storeId, productId: sel.product.id, prompt, title: title.trim(), size, useProductImage } });
      toast.ok("The image is being made. It shows below when it is ready.");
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
      <PageHeader title="Image studio" sub="Your image library per product: upload photos or generate them with AI. Approved images show on the Shopify product and in the chat." />
      <div className="card mb-8 space-y-5">
        <StoreProductPicker onChange={onPick} />
        <div>
          {canUpload && canGenerate && <SourceTabs value={tab} onChange={setTab} />}
          {!canUpload && !canGenerate ? (
            <p className="text-sm text-slate-500">Your role can view media here but not add it.</p>
          ) : tab === "upload" ? (
            <MediaUpload kind="IMAGE" storeId={sel.storeId} productId={sel.product?.id} onDone={() => setRefresh((r) => r + 1)} />
          ) : (
            <form onSubmit={generate} className="space-y-4">
              <div>
                <label htmlFor="prompt" className="label">Prompt</label>
                <textarea id="prompt" rows={3} required className="input" placeholder="Same abaya with a hidden shoulder zip, studio light, white background" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <div className="min-w-56 flex-1">
                  <label htmlFor="ititle" className="label">Title shown in the chat</label>
                  <input id="ititle" className="input" maxLength={80} placeholder="Hidden shoulder zip" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="size" className="label">Size</label>
                  <select id="size" className="input" value={size} onChange={(e) => setSize(e.target.value)}>
                    <option value="1024x1024">Square 1024×1024</option>
                    <option value="1024x1536">Portrait 1024×1536</option>
                    <option value="1536x1024">Landscape 1536×1024</option>
                  </select>
                </div>
                <button className="btn-primary ml-auto" disabled={busy || !sel.product}>{busy ? "Queuing…" : "Generate image"}</button>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={useProductImage} disabled={!sel.product?.imageUrl} onChange={(e) => setUseProductImage(e.target.checked)} />
                Edit the product photo (keeps the real garment)
              </label>
            </form>
          )}
        </div>
      </div>
      {sel.storeId && <MediaLibrary kind="IMAGE" storeId={sel.storeId} productId={sel.product?.id} refresh={refresh} />}
    </>
  );
}
