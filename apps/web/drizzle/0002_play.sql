CREATE TABLE "match" (
	"id" text PRIMARY KEY NOT NULL,
	"format" text NOT NULL,
	"best_of" integer NOT NULL,
	"clock" text NOT NULL,
	"source" text NOT NULL,
	"rated" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"winner_seat" integer,
	"end_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "match_game" (
	"match_id" text NOT NULL,
	"game_no" integer NOT NULL,
	"winner_seat" integer,
	"reason" text NOT NULL,
	"log" jsonb NOT NULL,
	"ended_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_game_match_id_game_no_pk" PRIMARY KEY("match_id","game_no")
);
--> statement-breakpoint
CREATE TABLE "match_player" (
	"match_id" text NOT NULL,
	"seat" integer NOT NULL,
	"user_id" text,
	"name" text NOT NULL,
	"deck_id" text NOT NULL,
	"deck_version_id" integer NOT NULL,
	"games_won" integer DEFAULT 0 NOT NULL,
	"result" text,
	CONSTRAINT "match_player_match_id_seat_pk" PRIMARY KEY("match_id","seat")
);
--> statement-breakpoint
CREATE TABLE "open_game" (
	"id" text PRIMARY KEY NOT NULL,
	"host_id" text NOT NULL,
	"host_deck_id" text NOT NULL,
	"host_deck_version_id" integer NOT NULL,
	"format" text NOT NULL,
	"best_of" integer NOT NULL,
	"clock" text NOT NULL,
	"password_hash" text,
	"invited_id" text,
	"status" text DEFAULT 'open' NOT NULL,
	"match_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queue_entry" (
	"user_id" text PRIMARY KEY NOT NULL,
	"queue" text NOT NULL,
	"deck_id" text NOT NULL,
	"deck_version_id" integer NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_game" ADD CONSTRAINT "match_game_match_id_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."match"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_player" ADD CONSTRAINT "match_player_match_id_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."match"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_player" ADD CONSTRAINT "match_player_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_player" ADD CONSTRAINT "match_player_deck_id_deck_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."deck"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_player" ADD CONSTRAINT "match_player_deck_version_id_deck_version_id_fk" FOREIGN KEY ("deck_version_id") REFERENCES "public"."deck_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_game" ADD CONSTRAINT "open_game_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_game" ADD CONSTRAINT "open_game_host_deck_id_deck_id_fk" FOREIGN KEY ("host_deck_id") REFERENCES "public"."deck"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_game" ADD CONSTRAINT "open_game_host_deck_version_id_deck_version_id_fk" FOREIGN KEY ("host_deck_version_id") REFERENCES "public"."deck_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_game" ADD CONSTRAINT "open_game_invited_id_user_id_fk" FOREIGN KEY ("invited_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "open_game" ADD CONSTRAINT "open_game_match_id_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."match"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_deck_id_deck_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."deck"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "queue_entry" ADD CONSTRAINT "queue_entry_deck_version_id_deck_version_id_fk" FOREIGN KEY ("deck_version_id") REFERENCES "public"."deck_version"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "match_status" ON "match" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "match_player_user" ON "match_player" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "open_game_status" ON "open_game" USING btree ("status","created_at");