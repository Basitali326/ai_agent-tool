-- The prompt for an item's next version: improved from a reject comment, or edited by hand.
-- Asset.prompt stays the prompt the item was really made with. Empty = nothing changed yet.
ALTER TABLE "Asset" ADD COLUMN "nextPrompt" TEXT NOT NULL DEFAULT '';
