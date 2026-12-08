export type Store = { id: string; name: string; shopDomain: string; lastSyncAt: string | null; clientId: string | null; _count: { products: number } };
export type Product = {
  id: string; title: string; handle: string; imageUrl: string | null;
  price?: string | null; status?: string; productType?: string; tags?: string; description?: string;
};
export type CatalogProduct = Product & { media: Partial<Record<"APPROVED" | "PENDING" | "GENERATING" | "REJECTED" | "FAILED", number>> };
export type Asset = {
  id: string; kind: "IMAGE" | "VIDEO"; status: string; prompt: string; model: string; filePath: string | null;
  error: string | null; shopifyMediaId: string | null; createdAt: string; progress?: number;
  product?: { title: string }; store?: { name: string };
};
export type ChatCard =
  | { type: "product"; id: string; title: string; handle: string; price: string | null; imageUrl: string | null }
  | { type: "media"; kind: "IMAGE" | "VIDEO"; url: string; productTitle: string };
export type ChatMsg = { id?: string; role: "user" | "assistant"; content: string; cards?: ChatCard[]; rating?: number | null; createdAt?: string };
export type Chatbot = {
  storeId: string; publicKey: string; enabled: boolean; name: string; greeting: string; color: string;
  instructions: string; origins: string; shopDomain: string; widgetSrc: string;
};
