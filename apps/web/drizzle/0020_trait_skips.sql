CREATE TABLE "trait_skip" (
	"id" serial PRIMARY KEY NOT NULL,
	"trait_a" text NOT NULL,
	"deck_version_a" integer NOT NULL,
	"trait_b" text NOT NULL,
	"deck_version_b" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
