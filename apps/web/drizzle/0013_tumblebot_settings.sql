ALTER TABLE "tournament" ADD COLUMN "bot_min" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tournament" ADD COLUMN "bot_fill" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "tournament_player" ADD COLUMN "bot" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tournament_template" ADD COLUMN "bot_min" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tournament_template" ADD COLUMN "bot_fill" text DEFAULT 'none' NOT NULL;