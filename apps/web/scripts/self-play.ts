/**
 * TumbleBot against itself, for player one / player two statistics. Each call is one step of a batch: it tidies the
 * batch's ended matches and starts new ones. deploy/self-play.sh calls it until the batch has its games.
 *
 * Arguments: <batch> <games wanted> <most at once; 0 starts none>. The batch is the start of its match IDs.
 *
 * A match here is an ordinary unrated single game against the AI, with the AI in both seats and each deck picked from
 * TumbleBot's choice list, so the game server's events record it like any other. After a match ends, its decks are
 * unlinked from the match (the statistics keep their own copy), so it doesn't count as a use of a public deck.
 */
import { randomBytes } from "node:crypto";
import { and, eq, inArray, isNotNull, like, sql } from "drizzle-orm";
import { getDb } from "../src/db";
import { gameStat, match, matchPlayer } from "../src/db/schema";

import { gameServer, gameServerMatchCount } from "../src/lib/game-server";
import { maintenance } from "../src/lib/maintenance";
import { AI_NAME, botChoiceDecks, sendMatch } from "../src/lib/play";
import { PLAY_FORMATS } from "../src/lib/play-config";

/** A game still going after this long is taken as hung: it is dropped without a result and replaced. */
const HUNG_MS = 45 * 60_000;
/** More matches than this ending without a game means something is wrong: stop starting them. */
const MAX_LOST = 15;

async function main() {
  const [batch = "", wantedArg, atOnceArg] = process.argv.slice(2);
  const wanted = Number(wantedArg);
  let atOnce = Number(atOnceArg);
  if (!/^[a-z0-9]{2,8}$/.test(batch) || !Number.isInteger(wanted) || !Number.isInteger(atOnce)) throw new Error("arguments: <batch> <games> <at once>");
  const db = getDb();
  const ours = like(match.id, `${batch}-%`);

  for (const m of await db.select().from(match).where(and(ours, inArray(match.status, ["starting", "playing"])))) {
    // A drawn game would be followed by another in the same match: the batch wants single games, so the match ends here
    const [played] = await db.select({ n: gameStat.gameNo }).from(gameStat).where(eq(gameStat.matchId, m.id)).limit(1);
    if (played) {
      await gameServer().deleteMatch(m.id);
      await db.update(match).set({ status: "finished", endReason: "draw", finishedAt: new Date() }).where(and(eq(match.id, m.id), inArray(match.status, ["starting", "playing"])));
      continue;
    }
    if (Date.now() - m.createdAt.getTime() < HUNG_MS) continue;
    console.log("hung, dropped", m.id);
    await gameServer().deleteMatch(m.id);
    await db.update(match).set({ status: "aborted", endReason: "hung", finishedAt: new Date() }).where(eq(match.id, m.id));
  }

  const ended = await db.selectDistinct({ id: match.id, status: match.status, reason: match.endReason }).from(match)
    .innerJoin(matchPlayer, eq(matchPlayer.matchId, match.id))
    .where(and(ours, inArray(match.status, ["finished", "aborted"]), isNotNull(matchPlayer.deckId)));
  for (const m of ended) {
    console.log("ended", m.id, m.status, m.reason);
    await db.update(matchPlayer).set({ deckId: null, deckVersionId: null }).where(eq(matchPlayer.matchId, m.id));
    // The game server holds a finished match for 30 minutes; nobody will come back to this one
    await gameServer().deleteMatch(m.id).catch((e) => console.log("delete failed", m.id, String(e)));
  }

  const count = async () => {
    const [g] = await db.select({ n: sql<number>`count(*)::int` }).from(gameStat).where(and(like(gameStat.matchId, `${batch}-%`), eq(gameStat.gameNo, 1), eq(gameStat.excluded, false)));
    const rows = await db.select({ status: match.status }).from(match).where(ours);
    return {
      done: g!.n,
      active: rows.filter((r) => r.status === "starting" || r.status === "playing").length,
      lost: rows.filter((r) => r.status === "aborted").length,
    };
  };
  let n = await count();
  // With other games on the server (people playing), only one of these at a time
  const all = await gameServerMatchCount();
  if (all === null) atOnce = 0;
  else if (all > n.active) atOnce = Math.min(atOnce, 1);

  const format = PLAY_FORMATS[0];
  while (n.done + n.active < wanted && n.active < atOnce && n.lost <= MAX_LOST && !maintenance()) {
    const decks = await botChoiceDecks(db, format);
    const pick = () => decks[Math.floor(Math.random() * decks.length)]!;
    if (!decks.length) throw new Error("TumbleBot has no decks to choose from");
    const id = `${batch}-${randomBytes(9).toString("base64url")}`;
    const seats = [pick(), pick()];
    await db.transaction(async (tx) => {
      await tx.insert(match).values({ id, format, bestOf: 1, clock: "none", source: "ai", rated: false, status: "starting" });
      await tx.insert(matchPlayer).values(seats.map((d, i) => ({
        matchId: id, seat: i + 1, userId: null, name: i ? `${AI_NAME} 2` : AI_NAME, deckId: d.id, deckVersionId: d.versionId,
      })));
    });
    await sendMatch(db, id);
    console.log("started", id, `(${decks.length} decks to choose from)`);
    n = await count();
  }

  console.log(`STATE done=${n.done} active=${n.active} lost=${n.lost} wanted=${wanted}`);
  if (n.done >= wanted && !n.active) console.log("BATCH COMPLETE");
  if (n.lost > MAX_LOST) console.log("TOO MANY LOST");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
