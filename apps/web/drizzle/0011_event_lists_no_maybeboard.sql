DROP INDEX "deck_source_version";--> statement-breakpoint
ALTER TABLE "deck" ADD COLUMN "with_maybe" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "deck_source_version" ON "deck" USING btree ("source_version_id","with_maybe") WHERE "deck"."source_version_id" is not null;
--> statement-breakpoint
-- Lists published by hand (so far: from the migration of public decks) that have a maybeboard keep it.
UPDATE "deck" d SET "with_maybe" = true FROM "deck_version" v WHERE v."id" = d."current_version_id" AND d."source_version_id" IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(v."entries") e WHERE e->>'section' = 'maybe');--> statement-breakpoint
-- Old imported event lists have no maybeboard.
UPDATE "deck_version" v SET "entries" = COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(v."entries") e WHERE e->>'section' <> 'maybe'), '[]'::jsonb), "categories" = v."categories" - 'maybe'
FROM "deck" d WHERE d."id" = v."deck_id" AND d."published" AND d."legacy_id" IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(v."entries") e WHERE e->>'section' = 'maybe');
