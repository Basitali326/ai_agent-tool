-- Media Library: one table for every stored file. Existing Images/Videos are copied in.
-- CreateTable
CREATE TABLE "MediaFile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL DEFAULT '',
    "size" INTEGER NOT NULL DEFAULT 0,
    "location" TEXT NOT NULL,
    "folder" TEXT NOT NULL DEFAULT '',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "alt" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'UPLOAD',
    "storeId" TEXT,
    "productId" TEXT,
    "assetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MediaFile_assetId_key" ON "MediaFile"("assetId");

-- CreateIndex
CREATE INDEX "MediaFile_kind_createdAt_idx" ON "MediaFile"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "MediaFile_folder_idx" ON "MediaFile"("folder");

-- CreateIndex
CREATE INDEX "MediaFile_createdAt_idx" ON "MediaFile"("createdAt");

-- AddForeignKey
ALTER TABLE "MediaFile" ADD CONSTRAINT "MediaFile_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaFile" ADD CONSTRAINT "MediaFile_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaFile" ADD CONSTRAINT "MediaFile_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill: every image or video that already has a file.
INSERT INTO "MediaFile" ("id", "name", "kind", "mimeType", "size", "location", "folder", "source", "storeId", "productId", "assetId", "createdAt", "updatedAt")
SELECT
  'mf_' || a."id",
  LEFT(COALESCE(NULLIF(a."title", ''), NULLIF(a."prompt", ''), a."id"), 120),
  a."kind",
  CASE
    WHEN a."kind" = 'VIDEO' AND a."filePath" ILIKE '%.webm%' THEN 'video/webm'
    WHEN a."kind" = 'VIDEO' AND a."filePath" ILIKE '%.mov%' THEN 'video/quicktime'
    WHEN a."kind" = 'VIDEO' THEN 'video/mp4'
    WHEN a."filePath" ILIKE '%.jpg%' OR a."filePath" ILIKE '%.jpeg%' THEN 'image/jpeg'
    WHEN a."filePath" ILIKE '%.webp%' THEN 'image/webp'
    ELSE 'image/png'
  END,
  0,
  a."filePath",
  CASE WHEN a."kind" = 'VIDEO' THEN 'Videos' ELSE 'Images' END,
  a."source",
  a."storeId",
  a."productId",
  a."id",
  a."createdAt",
  CURRENT_TIMESTAMP
FROM "Asset" a
WHERE a."filePath" IS NOT NULL AND a."filePath" <> ''
ON CONFLICT DO NOTHING;
