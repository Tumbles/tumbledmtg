CREATE TABLE "game_stat" (
	"match_id" text NOT NULL,
	"game_no" integer NOT NULL,
	"ended_at" timestamp with time zone DEFAULT now() NOT NULL,
	"format" text NOT NULL,
	"best_of" integer NOT NULL,
	"source" text NOT NULL,
	"queue" text,
	"rated" boolean NOT NULL,
	"seat1_ai" boolean NOT NULL,
	"seat2_ai" boolean NOT NULL,
	"first_seat" integer,
	"winner_seat" integer,
	"reason" text NOT NULL,
	"emblems" text,
	"seat1_bot" boolean DEFAULT false NOT NULL,
	"seat2_bot" boolean DEFAULT false NOT NULL,
	"excluded" boolean DEFAULT false NOT NULL,
	CONSTRAINT "game_stat_match_id_game_no_pk" PRIMARY KEY("match_id","game_no")
);
--> statement-breakpoint
CREATE TABLE "stats_rules_period" (
	"id" serial PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"label" text NOT NULL,
	"emblems" text
);
--> statement-breakpoint
CREATE TABLE "stats_sheet" (
	"id" integer PRIMARY KEY NOT NULL,
	"first_sent_at" timestamp with time zone NOT NULL,
	"last_sent_at" timestamp with time zone NOT NULL,
	"signature" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "game_stat_ended" ON "game_stat" USING btree ("ended_at");