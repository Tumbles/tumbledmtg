CREATE TABLE "daily_deck" (
	"day" integer PRIMARY KEY NOT NULL,
	"deck_id" text NOT NULL
);
--> statement-breakpoint
-- The decks shown from 17 to 21 December 2026, so the no-repeat rule starts from what visitors saw
INSERT INTO "daily_deck" ("day", "deck_id") VALUES
	(20804, 'f1vfSzaYhz1g1f5Ukoog'), (20805, 'f1vfSzaYhz1g1f5Ukoog'), (20806, 'f1vfSzaYhz1g1f5Ukoog'), (20807, 'woWmNEDOaBSAl4hfpAYz'), (20808, 'f1vfSzaYhz1g1f5Ukoog')
ON CONFLICT DO NOTHING;
