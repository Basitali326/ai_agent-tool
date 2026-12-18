-- Functional needs (need -> solution map), need-tagged media with unique keywords, and Library file details.
-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "keyword" TEXT,
ADD COLUMN     "needId" TEXT;

-- AlterTable
ALTER TABLE "MediaFile" ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "height" INTEGER,
ADD COLUMN     "scanStatus" TEXT NOT NULL DEFAULT 'SKIPPED',
ADD COLUMN     "thumbLocation" TEXT,
ADD COLUMN     "width" INTEGER;

-- CreateTable
CREATE TABLE "Need" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "labelAr" TEXT NOT NULL DEFAULT '',
    "helpsWith" TEXT NOT NULL DEFAULT '',
    "prompt" TEXT NOT NULL DEFAULT '',
    "keywords" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Need_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Need_code_key" ON "Need"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_keyword_key" ON "Asset"("keyword");

-- CreateIndex
CREATE INDEX "Asset_productId_needId_idx" ON "Asset"("productId", "needId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaFile_externalId_key" ON "MediaFile"("externalId");

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_needId_fkey" FOREIGN KEY ("needId") REFERENCES "Need"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Starter need -> solution list from the 16 Dec meeting. Editable on the Content -> Needs page.
INSERT INTO "Need" ("id", "code", "label", "labelAr", "helpsWith", "prompt", "keywords", "sortOrder", "updatedAt") VALUES
('need_hidden_zipper', 'hidden-zipper', 'Hidden zipper', 'سحاب مخفي', 'Easy dressing without buttons, dressing with help',
 'Show a neat hidden zipper sewn invisibly into the seam, partly open so the zip is visible, close-up of the opening.',
 'zip, zipper, hidden zip, hidden zipper, invisible zip, سحاب, سحاب مخفي', 10, CURRENT_TIMESTAMP),
('need_magnetic_closure', 'magnetic-closure', 'Magnetic closure', 'إغلاق مغناطيسي', 'Weak hands or grip, one-handed dressing (not for pacemakers)',
 'Show discreet magnetic closures along the front opening, one side slightly lifted so the hidden magnets are visible.',
 'magnet, magnets, magnetic, magnetic closure, magnetic buttons, مغناطيس, مغناطيسي', 20, CURRENT_TIMESTAMP),
('need_velcro_closure', 'velcro-closure', 'Velcro closure', 'إغلاق لاصق', 'Weak hands or grip, no buttons',
 'Show a soft hook-and-loop (velcro) closure strip hidden under the placket, opened slightly to show it.',
 'velcro, hook and loop, sticky closure, فيلكرو, لاصق', 30, CURRENT_TIMESTAMP),
('need_snap_buttons', 'snap-buttons', 'Snap buttons', 'أزرار كبس', 'Easy closing, safe with pacemakers and implants',
 'Show large easy-press snap buttons along the opening, one snap open, close-up detail.',
 'snap, snaps, press studs, popper, poppers, كبس, أزرار كبس', 40, CURRENT_TIMESTAMP),
('need_short_back_closure', 'short-back-closure', 'Short or back closure', 'إغلاق قصير أو خلفي', 'Weak foot or leg, dressing seated or with help',
 'Show a short opening at the back of the garment that makes it easy to put on while seated, back view.',
 'back closure, back opening, short closure, opening at the back, فتحة خلفية, إغلاق خلفي', 50, CURRENT_TIMESTAMP),
('need_side_opening', 'side-opening', 'Side opening', 'فتحة جانبية', 'Dressing lying down or with a carer, limited arm movement',
 'Show a long side opening from underarm to hem that lets the garment open flat, side view.',
 'side opening, side zip, opens at the side, فتحة جانبية', 60, CURRENT_TIMESTAMP),
('need_seated_cut', 'seated-cut', 'Seated cut', 'قصة للجلوس', 'Wheelchair users, people who sit most of the day',
 'Show the garment worn seated in a chair, with a shorter front hem and extra room at the back so it does not bunch, side view.',
 'seated, sitting, wheelchair, seated cut, sitting hem, كرسي متحرك, جلوس', 70, CURRENT_TIMESTAMP),
('need_wide_opening', 'wide-opening', 'Wide neck and sleeves', 'فتحة رقبة وأكمام واسعة', 'Stiff shoulders or arms, limited reach',
 'Show a wide neckline and roomy sleeve openings that slip on easily, front view with arms slightly raised.',
 'wide neck, wide sleeves, easy over the head, loose sleeves, رقبة واسعة, أكمام واسعة', 80, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
