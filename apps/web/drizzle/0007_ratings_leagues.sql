CREATE TABLE "league_run" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"month" text NOT NULL,
	"format" text NOT NULL,
	"deck_id" text NOT NULL,
	"deck_version_id" integer NOT NULL,
	"status" text NOT NULL,
	"end_reason" text,
	"wins" integer DEFAULT 0 NOT NULL,
	"losses" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "legacy_player" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"legacy_user_id" text,
	"user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rating" (
	"player_key" text NOT NULL,
	"format" text NOT NULL,
	"user_id" text,
	"rating" double precision NOT NULL,
	"rd" double precision NOT NULL,
	"volatility" double precision NOT NULL,
	"last_rated_at" timestamp with time zone NOT NULL,
	"wins" integer DEFAULT 0 NOT NULL,
	"losses" integer DEFAULT 0 NOT NULL,
	"draws" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "rating_player_key_format_pk" PRIMARY KEY("player_key","format")
);
--> statement-breakpoint
ALTER TABLE "match_player" ALTER COLUMN "deck_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "match_player" ALTER COLUMN "deck_version_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "match" ADD COLUMN "legacy" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "match_player" ADD COLUMN "league_run_id" text;--> statement-breakpoint
ALTER TABLE "match_player" ADD COLUMN "legacy_player_id" text;--> statement-breakpoint
ALTER TABLE "match_player" ADD COLUMN "shown_before" integer;--> statement-breakpoint
ALTER TABLE "match_player" ADD COLUMN "shown_after" integer;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD COLUMN "league_run_id" text;--> statement-breakpoint
ALTER TABLE "league_run" ADD CONSTRAINT "league_run_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_run" ADD CONSTRAINT "league_run_deck_id_deck_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."deck"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_run" ADD CONSTRAINT "league_run_deck_version_id_deck_version_id_fk" FOREIGN KEY ("deck_version_id") REFERENCES "public"."deck_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legacy_player" ADD CONSTRAINT "legacy_player_legacy_user_id_legacy_user_id_fk" FOREIGN KEY ("legacy_user_id") REFERENCES "public"."legacy_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legacy_player" ADD CONSTRAINT "legacy_player_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating" ADD CONSTRAINT "rating_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "league_run_active" ON "league_run" USING btree ("user_id") WHERE "league_run"."status" = 'active';--> statement-breakpoint
CREATE INDEX "league_run_month" ON "league_run" USING btree ("month","status");--> statement-breakpoint
CREATE INDEX "league_run_version" ON "league_run" USING btree ("deck_version_id");--> statement-breakpoint
CREATE INDEX "rating_ladder" ON "rating" USING btree ("format","last_rated_at");--> statement-breakpoint
ALTER TABLE "match_player" ADD CONSTRAINT "match_player_league_run_id_league_run_id_fk" FOREIGN KEY ("league_run_id") REFERENCES "public"."league_run"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_player" ADD CONSTRAINT "match_player_legacy_player_id_legacy_player_id_fk" FOREIGN KEY ("legacy_player_id") REFERENCES "public"."legacy_player"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_league_run_id_league_run_id_fk" FOREIGN KEY ("league_run_id") REFERENCES "public"."league_run"("id") ON DELETE cascade ON UPDATE no action;