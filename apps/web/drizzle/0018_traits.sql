CREATE TABLE "trait_pick" (
	"id" serial PRIMARY KEY NOT NULL,
	"weight" real NOT NULL,
	"hi_trait" text NOT NULL,
	"hi_deck_version_id" integer NOT NULL,
	"lo_trait" text NOT NULL,
	"lo_deck_version_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trait_result" (
	"id" integer PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trait_version_link" (
	"id" serial PRIMARY KEY NOT NULL,
	"version_a" integer NOT NULL,
	"version_b" integer NOT NULL,
	"same" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trait_version_link_pair" UNIQUE("version_a","version_b")
);
