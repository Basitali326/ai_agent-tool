-- Client feedback: price on pre-orders, and one name only in the greeting.
ALTER TABLE "PreOrder" ADD COLUMN "price" TEXT NOT NULL DEFAULT '';
UPDATE "Chatbot" SET "greeting" = 'Hi, I''m Noor, your stylist. Who are we dressing today?'
WHERE "name" = 'Noor' AND "greeting" ILIKE '%assistant%';
