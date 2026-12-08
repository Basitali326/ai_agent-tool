"use client";
import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import type { Asset, Product } from "@/lib/types";
import { Alert, PageHeader, useLoad } from "@/components/ui";
import StoreProductPicker from "@/components/StoreProductPicker";
import AssetGrid from "@/components/AssetGrid";

export default function Images() {
  const [sel, setSel] = useState<{ storeId: string; product: Product | null }>({ storeId: "", product: null });
  const [prompt, setPrompt] = useState("");
  const [size, setSize] = useState("1024x1024");
  const [useProductImage, setUseProductImage] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data: assets, reload } = useLoad(useCallback(() => api<Asset[]>("/assets?kind=IMAGE&take=24"), []));
  const onPick = useCallback((v: typeof sel) => setSel(v), []);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (!sel.product) return;
    setBusy(true);
    setError("");
    try {
      await api("/generate/image", { method: "POST", json: { storeId: sel.storeId, productId: sel.product.id, prompt, size, useProductImage } });
      setPrompt("");
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Image studio" sub="Generate product images with OpenAI. New images wait for approval." />
      <Alert msg={error} />
      <form onSubmit={generate} className="card mb-8 space-y-4">
        <StoreProductPicker onChange={onPick} />
        <div>
          <label htmlFor="prompt" className="label">Prompt</label>
          <textarea id="prompt" rows={3} required className="input" placeholder="Same abaya with a hidden shoulder zip, studio light, white background" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="size" className="label">Size</label>
            <select id="size" className="input" value={size} onChange={(e) => setSize(e.target.value)}>
              <option value="1024x1024">Square 1024×1024</option>
              <option value="1024x1536">Portrait 1024×1536</option>
              <option value="1536x1024">Landscape 1536×1024</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={useProductImage} disabled={!sel.product?.imageUrl} onChange={(e) => setUseProductImage(e.target.checked)} />
            Edit the product photo (keeps the real garment)
          </label>
          <button className="btn-primary ml-auto" disabled={busy || !sel.product}>{busy ? "Generating… (~30s)" : "Generate image"}</button>
        </div>
      </form>
      <h2 className="mb-3 text-lg font-semibold">Recent images</h2>
      {assets ? <AssetGrid assets={assets} /> : <div className="skeleton h-48" />}
    </>
  );
}
