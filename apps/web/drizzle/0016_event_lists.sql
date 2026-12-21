DROP INDEX "deck_source_version";--> statement-breakpoint
ALTER TABLE "deck" ADD COLUMN "event_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "deck_event_key" ON "deck" USING btree ("event_key");--> statement-breakpoint
CREATE UNIQUE INDEX "deck_source_version" ON "deck" USING btree ("source_version_id","with_maybe") WHERE "deck"."source_version_id" is not null and "deck"."event_key" is null;