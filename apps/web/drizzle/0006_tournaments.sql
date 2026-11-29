CREATE TABLE "tournament" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"format" text NOT NULL,
	"structure" text NOT NULL,
	"seeding" text DEFAULT 'random' NOT NULL,
	"top_cut" integer DEFAULT 0 NOT NULL,
	"swiss_rounds" integer,
	"starts_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'upcoming' NOT NULL,
	"cancel_reason" text,
	"template_id" text,
	"created_by" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"legacy" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tournament_template_start" UNIQUE("template_id","starts_at")
);
--> statement-breakpoint
CREATE TABLE "tournament_player" (
	"id" serial PRIMARY KEY NOT NULL,
	"tournament_id" text NOT NULL,
	"user_id" text,
	"name" text NOT NULL,
	"legacy_user_id" text,
	"deck_id" text,
	"deck_version_id" integer,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"checked_in_at" timestamp with time zone,
	"voted_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"dropped_at" timestamp with time zone,
	"seed" integer,
	"place_low" integer,
	"place_high" integer,
	"stars" integer,
	"stars_override" integer,
	CONSTRAINT "tournament_player_user" UNIQUE("tournament_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "tournament_round" (
	"tournament_id" text NOT NULL,
	"round_no" integer NOT NULL,
	"stage" text NOT NULL,
	"byes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tournament_round_tournament_id_round_no_pk" PRIMARY KEY("tournament_id","round_no")
);
--> statement-breakpoint
CREATE TABLE "tournament_template" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"format" text NOT NULL,
	"weekday" integer NOT NULL,
	"time" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match" ADD COLUMN "tournament_id" text;--> statement-breakpoint
ALTER TABLE "match" ADD COLUMN "round_no" integer;--> statement-breakpoint
ALTER TABLE "match" ADD COLUMN "table_no" integer;--> statement-breakpoint
ALTER TABLE "tournament" ADD CONSTRAINT "tournament_template_id_tournament_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."tournament_template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament" ADD CONSTRAINT "tournament_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_player" ADD CONSTRAINT "tournament_player_tournament_id_tournament_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournament"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_player" ADD CONSTRAINT "tournament_player_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_player" ADD CONSTRAINT "tournament_player_legacy_user_id_legacy_user_id_fk" FOREIGN KEY ("legacy_user_id") REFERENCES "public"."legacy_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_player" ADD CONSTRAINT "tournament_player_deck_id_deck_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."deck"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_player" ADD CONSTRAINT "tournament_player_deck_version_id_deck_version_id_fk" FOREIGN KEY ("deck_version_id") REFERENCES "public"."deck_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_round" ADD CONSTRAINT "tournament_round_tournament_id_tournament_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournament"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_template" ADD CONSTRAINT "tournament_template_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tournament_status" ON "tournament" USING btree ("status","starts_at");--> statement-breakpoint
CREATE INDEX "tournament_player_by_user" ON "tournament_player" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "match_tournament" ON "match" USING btree ("tournament_id","round_no");