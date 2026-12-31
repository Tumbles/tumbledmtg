import { startBotLoop, stopBotLoop } from "@/lib/bot-loop";
import { body, playAction, str } from "@/lib/play-route";

/** An admin starts TumbleBot against itself, over and over for spectating (`{ deck1, deck2 }`, each empty for a random choice-list deck), or stops it (`{ stop: true }`). */
export async function POST(req: Request) {
  const b = await body(req);
  return playAction(async (db, me) => {
    if (b.stop === true) return void (await stopBotLoop(db, me));
    return { id: await startBotLoop(db, me, [str(b.deck1), str(b.deck2)], b.bestOf === 1 ? 1 : 3) };
  });
}
