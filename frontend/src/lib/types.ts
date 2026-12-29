export type Store = { id: string; name: string; shopDomain: string; lastSyncAt: string | null; clientId: string | null; _count: { products: number } };
export type Product = {
  id: string; title: string; handle: string; imageUrl: string | null;
  price?: string | null; status?: string; productType?: string; tags?: string; description?: string;
};
export type CatalogProduct = Product & {
  media: Partial<Record<"APPROVED" | "PENDING" | "GENERATING" | "REJECTED" | "FAILED", number>>;
  questionCount: number;
};
export type Paged<T> = { items: T[]; total: number; page: number; pageSize: number };
export type Reaction = "love" | "like" | "meh" | "dislike";
export type Reactions = Partial<Record<Reaction, number>>;
export type Asset = {
  id: string; kind: "IMAGE" | "VIDEO"; status: string; prompt: string; model: string; filePath: string | null;
  source: "AI" | "UPLOAD"; title: string; productId: string;
  error: string | null; shopifyMediaId: string | null; createdAt: string; progress?: number;
  product?: { title: string; handle?: string }; store?: { name: string }; reactions?: Reactions;
  needId?: string | null; keyword?: string | null; need?: { label: string } | null;
  /** The approved image / video Noor shows for its need. */
  isMain?: boolean; previewAt?: string | null; reviewNote?: string;
  /** Prompt for the next version (improved on reject, or edited by hand). Empty = same as `prompt`. */
  nextPrompt?: string;
  /** How it was made; `baseAssetId` is the image version it was edited from. */
  jobInput?: { baseAssetId?: string } | null;
};
export type Question = { id: string; storeId: string; productId: string | null; text: string; textAr: string; sortOrder: number };
export type FeedbackRow = {
  id: string; reaction: Reaction; visitorId: string; createdAt: string; updatedAt: string;
  asset: { id: string; kind: "IMAGE" | "VIDEO"; title: string; prompt: string; product: { title: string } } | null;
  message: { id: string; content: string; conversationId: string } | null;
};
export type ChatCard =
  | { type: "product"; id: string; title: string; handle: string; price: string | null; imageUrl: string | null }
  | { type: "media"; kind: "IMAGE" | "VIDEO"; url: string; productTitle: string; title?: string; ai?: boolean; making?: boolean }
  | { type: "steps"; items: string[] }
  | PreOrderCard;
export type PreOrderCard = {
  type: "preorder"; id: string; number: string; status: "DRAFT" | "REQUESTED" | "CONFIRMED" | "ORDERED" | "DONE" | "CANCELLED"; productTitle: string;
  forWhom: string; needs: string[]; changes: string[]; size: string; price: string; priceKnown: boolean; measurements: string; customerName: string; phone: string; email: string; area: string; quantity: number;
};
export type PreOrder = PreOrderCard & {
  conversationId: string | null; source: "CHAT" | "WEB"; language: "en" | "ar"; shopifyOrder: string; notes: string; createdAt: string; confirmedAt: string | null;
};
export type PreOrderDetail = PreOrder & { shopDomain: string; product: { handle: string; imageUrl: string | null } | null };
export type ChatMsg = {
  id?: string; role: "user" | "assistant"; content: string; cards?: ChatCard[]; rating?: number | null; createdAt?: string;
  reactions?: Reactions;
};
export type Design = {
  background: string; surface: string; text: string; font: "theme" | "serif" | "sans"; radius: number; width: number;
  position: "right" | "left"; launcher: "icon" | "label" | "orb" | "hidden"; launcherLabel: string; logoUrl?: string; productPagesOnly: boolean; autoOpen?: boolean;
  subtitle: string; placeholder: string; arabic: boolean; nameAr: string; greetingAr: string; subtitleAr: string; placeholderAr: string;
  showQuestions: boolean; showMedia: boolean; mediaHeading: string; mediaHeadingAr: string; showFeedback: boolean;
};
export type Chatbot = {
  storeId: string; publicKey: string; enabled: boolean; name: string; greeting: string; color: string;
  instructions: string; origins: string; shopDomain: string; widgetSrc: string; design: Design;
};
export type KnowledgeDoc = {
  id: string; kind: "STORE" | "POLICY" | "PAGE" | "FILE"; title: string; url: string | null; chars: number; sections: number; updatedAt: string;
};
export type SyncAll = { products: number; policies: number; pages: number; info: boolean; errors: string[] };
export type MediaKind = "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT" | "OTHER";
export type MediaFile = {
  id: string; name: string; kind: MediaKind; mimeType: string; size: number; folder: string; tags: string[]; alt: string;
  source: "UPLOAD" | "AI" | "SHOPIFY"; storeId: string | null; productId: string | null; assetId: string | null; createdAt: string; updatedAt: string;
  width: number | null; height: number | null; thumbLocation: string | null; scanStatus: "CLEAN" | "SKIPPED";
  product?: { title: string; handle: string } | null; store?: { name: string } | null;
};
export type LibrarySummary = {
  total: number; totalSize: number; kinds: Partial<Record<MediaKind, number>>; folders: { name: string; count: number }[]; driver: "local" | "blob";
};
export type Need = {
  id: string; code: string; label: string; labelAr: string; helpsWith: string; category: string; tasks: string; prompt: string; keywords: string;
  /** AI prompt templates; {product}, {person}, {she}, {her}, {him}, {herself} are filled per product. */
  imagePrompt: string; videoPrompt: string;
  sortOrder: number; active: boolean; media?: Partial<Record<string, number>>;
};
export type MediaCounts = Partial<Record<"APPROVED" | "PENDING" | "QUEUED" | "GENERATING" | "REJECTED" | "FAILED", number>>;
/** `needsLive`: needs with an approved main image or video. */
export type ContentProduct = Product & { media: MediaCounts; needsLive: number };
export type ContentShow = "all" | "needs" | "waiting" | "approved";
export type ContentProducts = Paged<ContentProduct> & { counts: Record<ContentShow, number>; needsTotal: number };
/** A need on a product page with all of its images and videos, main first. */
export type NeedMedia = Need & { images: Asset[]; videos: Asset[]; prompts: Record<"IMAGE" | "VIDEO", string> };
export type ContentDetail = {
  product: Product & { storeId: string; store: { id: string; name: string; shopDomain: string } };
  libraryCount: number;
  /** How many images (and how many videos) one need can hold. */
  perNeed: number;
  needs: NeedMedia[];
  other: Asset[];
};
