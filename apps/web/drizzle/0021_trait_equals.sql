ALTER TABLE "trait_pick" ADD COLUMN "equal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
INSERT INTO "trait_pick" ("weight", "equal", "hi_trait", "hi_deck_version_id", "lo_trait", "lo_deck_version_id", "created_at")
SELECT 1, true, "trait_a", "deck_version_a", "trait_b", "deck_version_b", "created_at" FROM "trait_skip" ORDER BY "id";--> statement-breakpoint
DROP TABLE "trait_skip";
