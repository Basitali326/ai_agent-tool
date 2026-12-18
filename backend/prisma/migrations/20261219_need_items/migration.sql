-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "isMain" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "jobInput" JSONB,
ADD COLUMN     "lockedAt" TIMESTAMP(3),
ADD COLUMN     "reviewNote" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "Usage" (
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Usage_pkey" PRIMARY KEY ("userId","day","action")
);

-- CreateIndex
CREATE INDEX "Asset_status_lockedAt_idx" ON "Asset"("status", "lockedAt");


-- Each product + need + kind with approved media gets its newest approved item as the main one.
UPDATE "Asset" a SET "isMain" = true
FROM (
  SELECT DISTINCT ON ("productId", "needId", "kind") "id"
  FROM "Asset"
  WHERE "needId" IS NOT NULL AND "status" = 'APPROVED'
  ORDER BY "productId", "needId", "kind", "createdAt" DESC
) m
WHERE a."id" = m."id";
