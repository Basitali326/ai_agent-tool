-- Noor: shopper memory, pre-orders, and the assistant's default name.
ALTER TABLE "Chatbot" ALTER COLUMN "name" SET DEFAULT 'Noor';
UPDATE "Chatbot" SET "name" = 'Noor' WHERE "name" = 'Store assistant';
ALTER TABLE "Chatbot" ALTER COLUMN "greeting" SET DEFAULT 'Hi, I''m Noor, your stylist. Who are we dressing today?';
UPDATE "Chatbot" SET "greeting" = 'Hi, I''m Noor, your stylist. Who are we dressing today?' WHERE "greeting" = 'Hi! Ask me about sizing, fabric or any product.';

-- CreateTable
CREATE TABLE "ShopperMemory" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "facts" TEXT NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShopperMemory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreOrder" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "storeId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "visitorId" TEXT,
    "productId" TEXT,
    "productTitle" TEXT NOT NULL,
    "forWhom" TEXT NOT NULL DEFAULT '',
    "needs" TEXT NOT NULL DEFAULT '[]',
    "changes" TEXT NOT NULL DEFAULT '[]',
    "size" TEXT NOT NULL DEFAULT '',
    "customerName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PreOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShopperMemory_storeId_visitorId_key" ON "ShopperMemory"("storeId", "visitorId");
CREATE UNIQUE INDEX "PreOrder_number_key" ON "PreOrder"("number");
CREATE INDEX "PreOrder_storeId_status_createdAt_idx" ON "PreOrder"("storeId", "status", "createdAt");
CREATE INDEX "PreOrder_conversationId_idx" ON "PreOrder"("conversationId");

-- AddForeignKey
ALTER TABLE "ShopperMemory" ADD CONSTRAINT "ShopperMemory_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PreOrder" ADD CONSTRAINT "PreOrder_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;
