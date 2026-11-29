ALTER TABLE "deck" ALTER COLUMN "owner_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "deck" ADD COLUMN "legacy_owner_id" text;--> statement-breakpoint
ALTER TABLE "deck" ADD CONSTRAINT "deck_legacy_owner_id_legacy_user_id_fk" FOREIGN KEY ("legacy_owner_id") REFERENCES "public"."legacy_user"("id") ON DELETE no action ON UPDATE no action;