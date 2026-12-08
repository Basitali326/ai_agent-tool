"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import type { Product, Store } from "@/lib/types";
import { useLoad } from "./ui";

/** Store + product selects shared by the image and video studios. */
export default function StoreProductPicker({ onChange }: { onChange: (v: { storeId: string; product: Product | null }) => void }) {
  const { data: stores } = useLoad(useCallback(() => api<Store[]>("/stores"), []));
  // ?store=&product= preselects (links from the Products page); used once.
  const params = useSearchParams();
  const wanted = useRef({ store: params.get("store") ?? "", product: params.get("product") ?? "" });
  const [storeId, setStoreId] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [productId, setProductId] = useState("");

  useEffect(() => {
    if (storeId || !stores?.[0]) return;
    setStoreId(stores.find((s) => s.id === wanted.current.store)?.id ?? stores[0].id);
  }, [stores, storeId]);

  useEffect(() => {
    if (!storeId) return;
    api<Product[]>(`/stores/${storeId}/products`).then((p) => {
      setProducts(p);
      const want = p.find((x) => x.id === wanted.current.product);
      wanted.current.product = "";
      setProductId(want?.id ?? p[0]?.id ?? "");
    });
  }, [storeId]);

  useEffect(() => {
    onChange({ storeId, product: products.find((p) => p.id === productId) ?? null });
  }, [storeId, productId, products, onChange]);

  if (stores && stores.length === 0) return <p className="text-sm text-slate-600">Add a store on the Stores page first.</p>;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor="store" className="label">Store</label>
        <select id="store" className="input" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
          {stores?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="product" className="label">Product</label>
        <select id="product" className="input" value={productId} onChange={(e) => setProductId(e.target.value)}>
          {products.length === 0 && <option value="">No products — sync the store first</option>}
          {products.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      </div>
    </div>
  );
}
