CREATE TABLE "deck" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"format" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"current_version_id" integer,
	"legacy_id" text,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deck_legacy_id_unique" UNIQUE("legacy_id")
);
--> statement-breakpoint
CREATE TABLE "deck_autosave" (
	"id" serial PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"deck_id" text,
	"name" text NOT NULL,
	"format" text NOT NULL,
	"categories" jsonb NOT NULL,
	"entries" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "deck_version" (
	"id" serial PRIMARY KEY NOT NULL,
	"deck_id" text NOT NULL,
	"version_no" integer NOT NULL,
	"categories" jsonb NOT NULL,
	"entries" jsonb NOT NULL,
	"legal" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deck_version_deck_no" UNIQUE("deck_id","version_no")
);
--> statement-breakpoint
ALTER TABLE "deck" ADD CONSTRAINT "deck_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_autosave" ADD CONSTRAINT "deck_autosave_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_autosave" ADD CONSTRAINT "deck_autosave_deck_id_deck_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."deck"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deck_version" ADD CONSTRAINT "deck_version_deck_id_deck_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."deck"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deck_owner" ON "deck" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "deck_visibility" ON "deck" USING btree ("visibility","updated_at");--> statement-breakpoint
CREATE INDEX "deck_autosave_owner" ON "deck_autosave" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "deck_version_entries" ON "deck_version" USING gin ("entries" jsonb_path_ops);