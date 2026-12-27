-- Pre-orders also come from the product page form (no chat), and the team records the Shopify order it makes by hand.
ALTER TABLE "PreOrder" ALTER COLUMN "conversationId" DROP NOT NULL;
ALTER TABLE "PreOrder" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'CHAT';
ALTER TABLE "PreOrder" ADD COLUMN "email" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PreOrder" ADD COLUMN "language" TEXT NOT NULL DEFAULT 'en';
ALTER TABLE "PreOrder" ADD COLUMN "quantity" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "PreOrder" ADD COLUMN "shopifyOrder" TEXT NOT NULL DEFAULT '';
