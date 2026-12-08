"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Asset, Product } from "@/lib/types";
import { Alert, PageHeader, useLoad } from "@/components/ui";
import StoreProductPicker from "@/components/StoreProductPicker";
import AssetGrid from "@/components/AssetGrid";

const POLL_MS = 10_000;

export default function Videos() {
  const [sel, setSel] = useState<{ storeId: string; product: Product | null }>({ storeId: "", product: null });
  const [prompt, setPrompt] = useState("");
  const [seconds, setSeconds] = useState("8");
  const [size, setSize] = useState("720x1280");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data: assets, reload, setData } = useLoad(useCallback(() => api<Asset[]>("/assets?kind=VIDEO&take=24"), []));
  const onPick = useCallback((v: typeof sel) => setSel(v), []);

  // Poll Sora for videos still generating.
  useEffect(() => {
    const generating = assets?.filter((a) => a.status === "GENERATING") ?? [];
    if (generating.length === 0) return;
    const t = setTimeout(async () => {
      const updated = await Promise.all(generating.map((a) => api<Asset>(`/generate/video/${a.id}/refresh`, { method: "POST" }).catch(() => a)));
      setData((prev) => prev?.map((a) => {
        const u = updated.find((x) => x.id === a.id);
        return u ? { ...a, ...u } : a;
      }) ?? prev);
    }, POLL_MS);
    return () => clearTimeout(t);
  }, [assets, setData]);

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (!sel.product) return;
    setBusy(true);
    setError("");
    try {
      await api("/generate/video", { method: "POST", json: { storeId: sel.storeId, productId: sel.product.id, prompt, seconds, size } });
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
      <PageHeader title="Video studio" sub="Generate short product videos with OpenAI Sora. Takes a few minutes; this page updates itself." />
      <Alert msg={error} />
      <form onSubmit={generate} className="card mb-8 space-y-4">
        <StoreProductPicker onChange={onPick} />
        <div>
          <label htmlFor="vprompt" className="label">Prompt</label>
          <textarea id="vprompt" rows={3} required className="input" placeholder="Model turns slowly showing the magnetic closures, soft daylight" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-end gap-4">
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
      </form>
      <h2 className="mb-3 text-lg font-semibold">Recent videos</h2>
      {assets ? <AssetGrid assets={assets} /> : <div className="skeleton h-48" />}
    </>
  );
}
