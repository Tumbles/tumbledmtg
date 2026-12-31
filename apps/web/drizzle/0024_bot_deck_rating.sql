CREATE TABLE "bot_deck_rating" (
	"deck_id" text PRIMARY KEY NOT NULL,
	"rating" double precision NOT NULL,
	"rd" double precision NOT NULL,
	"volatility" double precision NOT NULL,
	"last_rated_at" timestamp with time zone NOT NULL,
	"wins" integer DEFAULT 0 NOT NULL,
	"losses" integer DEFAULT 0 NOT NULL,
	"draws" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bot_deck_rating" ADD CONSTRAINT "bot_deck_rating_deck_id_deck_id_fk" FOREIGN KEY ("deck_id") REFERENCES "public"."deck"("id") ON DELETE cascade ON UPDATE no action;