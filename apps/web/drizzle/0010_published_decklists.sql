ALTER TABLE "deck" ADD COLUMN "published" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "deck" ADD COLUMN "source_deck_id" text;--> statement-breakpoint
ALTER TABLE "deck" ADD COLUMN "source_version_id" integer;--> statement-breakpoint
ALTER TABLE "deck" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "deck_source" ON "deck" USING btree ("source_deck_id");--> statement-breakpoint
CREATE UNIQUE INDEX "deck_source_version" ON "deck" USING btree ("source_version_id") WHERE "deck"."source_version_id" is not null;
--> statement-breakpoint
-- Old imported decklists are published, locked lists.
UPDATE "deck" SET "published" = true, "visibility" = 'public', "published_at" = "created_at" WHERE "legacy_id" IS NOT NULL;--> statement-breakpoint
-- A personal deck that was marked public: its current version becomes a published list.
INSERT INTO "deck" ("id", "owner_id", "legacy_owner_id", "name", "format", "description", "visibility", "published", "source_deck_id", "source_version_id", "published_at")
SELECT 'p' || substr(md5(d."id" || random()::text), 1, 10), d."owner_id", d."legacy_owner_id", d."name", d."format", d."description", 'public', true, d."id", d."current_version_id", now()
FROM "deck" d WHERE d."legacy_id" IS NULL AND NOT d."published" AND d."visibility" = 'public' AND d."deleted_at" IS NULL AND d."current_version_id" IS NOT NULL;--> statement-breakpoint
INSERT INTO "deck_version" ("deck_id", "version_no", "categories", "entries", "legal")
SELECT p."id", 1, v."categories", v."entries", v."legal" FROM "deck" p JOIN "deck_version" v ON v."id" = p."source_version_id" WHERE p."published" AND p."current_version_id" IS NULL;--> statement-breakpoint
UPDATE "deck" p SET "current_version_id" = v."id" FROM "deck_version" v WHERE v."deck_id" = p."id" AND p."published" AND p."current_version_id" IS NULL;--> statement-breakpoint
-- Personal decks are private to their owner.
UPDATE "deck" SET "visibility" = 'private' WHERE NOT "published";
