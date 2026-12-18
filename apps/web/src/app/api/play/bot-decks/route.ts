import { botChoiceDecks } from "@/lib/play";
import { playAction } from "@/lib/play-route";
import { PLAY_FORMATS } from "@/lib/play-config";

/** Whether TumbleBot's choice list has a deck that can be played. */
export async function GET() {
  return playAction(async (db) => ({ available: (await botChoiceDecks(db, PLAY_FORMATS[0])).length > 0 }));
}
