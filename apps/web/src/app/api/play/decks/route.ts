import { getFormat, validate } from "@tbld/rules";
import { findCard } from "@/lib/cards";
import { listMyDecks } from "@/lib/decks";
import { playAction } from "@/lib/play-route";
import { PLAY_FORMATS } from "@/lib/play-config";

/** The signed-in user's decks in formats played online, and whether each can be played. */
export async function GET() {
  return playAction(async (db, me) => ({
    decks: (await listMyDecks(db, me))
      .filter((d) => (PLAY_FORMATS as readonly string[]).includes(d.format))
      .map((d) => {
        const v = validate(getFormat(d.format), d.entries, findCard);
        const problem = !v.legal ? "Not legal" : !v.playableOnline ? "Has cards that can't be played online yet" : null;
        return { id: d.id, name: d.name, format: d.format, problem };
      }),
  }));
}
