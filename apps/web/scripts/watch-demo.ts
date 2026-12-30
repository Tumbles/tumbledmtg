/**
 * TumbleBot against itself in a custom game anyone can watch from the play page (Brett, 2026-12-30, to try spectating).
 * Each call is one step: it marks the batch's games out of the statistics, drops a hung match and starts a new match
 * when none is going. deploy/watch-demo.sh calls it every few seconds; with `stop` as the second argument it ends the
 * batch's matches instead.
 *
 * Arguments: <batch> [stop]. The batch is the start of its match IDs. The matches link no deck (so they count as no use
 * of a public deck), and every game they record is `excluded` from the statistics.
 */
import { randomBytes } from "node:crypto";
import { and, eq, inArray, like } from "drizzle-orm";
import { getDb } from "../src/db";
import { deckVersion, gameStat, match, matchPlayer } from "../src/db/schema";
import { BOT_AVATAR } from "../src/lib/bot";
import { eventsUrl, gameServer, siteUrl } from "../src/lib/game-server";
import { maintenance } from "../src/lib/maintenance";
import { AI_NAME, botChoiceDecks, gameDeck } from "../src/lib/play";
import { PLAY_FORMATS } from "../src/lib/play-config";

const HUNG_MS = 60 * 60_000;

async function main() {
  const [batch = "", mode] = process.argv.slice(2);
  if (!/^[a-z0-9]{2,8}$/.test(batch)) throw new Error("arguments: <batch> [stop]");
  const db = getDb();
  const ours = like(match.id, `${batch}-%`);
  await db.update(gameStat).set({ excluded: true }).where(and(like(gameStat.matchId, `${batch}-%`), eq(gameStat.excluded, false)));

  const active = await db.select().from(match).where(and(ours, inArray(match.status, ["starting", "playing"])));
  for (const m of active) {
    if (mode !== "stop" && Date.now() - m.createdAt.getTime() < HUNG_MS) continue;
    await gameServer().deleteMatch(m.id).catch((e) => console.log("delete failed", m.id, String(e)));
    await db.update(match).set({ status: "aborted", endReason: "cancelled", finishedAt: new Date() }).where(eq(match.id, m.id));
    console.log("ended", m.id);
  }
  if (mode === "stop") return void console.log("STOPPED");
  if (active.some((m) => Date.now() - m.createdAt.getTime() < HUNG_MS) || maintenance()) return void console.log("RUNNING");

  const format = PLAY_FORMATS[0];
  const decks = await botChoiceDecks(db, format);
  if (!decks.length) throw new Error("TumbleBot has no decks to choose from");
  const seats = [0, 1].map(() => decks[Math.floor(Math.random() * decks.length)]!);
  const lists = await db.select({ id: deckVersion.id, entries: deckVersion.entries }).from(deckVersion).where(inArray(deckVersion.id, seats.map((d) => d.versionId)));
  const names = [AI_NAME, `${AI_NAME} 2`];
  const id = `${batch}-${randomBytes(9).toString("base64url")}`;
  await db.transaction(async (tx) => {
    await tx.insert(match).values({ id, format, bestOf: 1, clock: "none", source: "custom", rated: false, status: "starting" });
    await tx.insert(matchPlayer).values(names.map((name, i) => ({ matchId: id, seat: i + 1, userId: null, name, deckId: null, deckVersionId: null })));
  });
  try {
    await gameServer().createMatch({
      matchId: id, format, bestOf: 1, clock: null, disconnectSeconds: 180, competitive: false, spectators: true, readySeconds: null, sideboardSeconds: null,
      players: names.map((name, i) => ({ seat: i + 1, ai: true, name, avatar: `${siteUrl()}${BOT_AVATAR}`, deck: gameDeck(format, lists.find((l) => l.id === seats[i]!.versionId)!.entries) })),
      eventsUrl: eventsUrl(), returnUrl: `${siteUrl()}/matches/${id}`,
    });
  } catch (e) {
    await db.update(match).set({ status: "aborted", endReason: "server_error", finishedAt: new Date() }).where(eq(match.id, id));
    throw e;
  }
  console.log("started", id);
}

main().then(() => process.exit(0), (e) => {
  console.error(e);
  process.exit(1);
});
