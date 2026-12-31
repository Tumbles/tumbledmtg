import { getFormat, validate } from "@tbld/rules";
import { findCard } from "@/lib/cards";
import { listBotChoiceRanked, listMyDecksRecent, listPublicDecksRanked, type RankedDeck } from "@/lib/decks";
import { playAction } from "@/lib/play-route";
import { PLAY_FORMATS } from "@/lib/play-config";

const view = (d: RankedDeck) => {
  const v = validate(getFormat(d.format), d.entries, findCard);
  const problem = !v.legal ? "Not legal" : !v.playableOnline ? "Has cards that can't be played online yet" : null;
  return { id: d.id, name: d.name, format: d.format, owner: d.owner, stars: d.stars, problem };
};

/** Playable decks first; the sort is stable, so the order within each group is kept. */
const playableFirst = (decks: ReturnType<typeof view>[]) => decks.sort((a, b) => Number(a.problem !== null) - Number(b.problem !== null));

/** The signed-in user's decks, other people's public decks, and TumbleBot's Choice decks, in formats played online, and whether each can be played. Each list is in display order. */
export async function GET() {
  return playAction(async (db, me) => ({
    decks: playableFirst((await listMyDecksRecent(db, me)).filter((d) => (PLAY_FORMATS as readonly string[]).includes(d.format)).map(view)),
    publicDecks: playableFirst((await listPublicDecksRanked(db, me, PLAY_FORMATS)).map(view)),
    botDecks: playableFirst((await listBotChoiceRanked(db, PLAY_FORMATS)).map(view)),
  }));
}
