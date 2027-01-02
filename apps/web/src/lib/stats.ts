import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { deck, deckVersion, gameStat, match, matchPlayer, statsRulesPeriod, statsSheet, user } from "@/db/schema";
import type { PlayedDeck } from "@/db/schema/stats";
import { siteUrl, type GameDeckCard } from "./game-server";
import { seriesOf } from "./bot-series";
import { gameDeck, type Tx } from "./play";
import { isBotLoop } from "./play-config";

/**
 * Player one / player two statistics: each finished game is recorded in `game_stat`, and the server sends the whole
 * set to a Google spreadsheet, through the Apps Script web app at STATS_SHEET_URL (deploy/stats-sheet.gs).
 */

/** What the game server says about a game, beyond its result. */
export interface GameFacts {
  firstSeat?: number | null;
  emblems?: string | null;
  botUsed?: boolean[];
  /** Each seat's deck as played in this game, by seat. */
  decks?: { main: GameDeckCard[]; sideboard: GameDeckCard[] }[];
}

/**
 * For this long after the spreadsheet is first filled, every new game is sent at once; afterwards once a day. No end
 * for now (Brett, 2027-01-01, until he asks for once a day again: it was seven days, `7 * 86_400_000`).
 */
export const SEND_EACH_GAME_MS: number = Infinity;

/** The site's day, which changes at 07:00 UTC with the Deck of the Day. */
const siteDay = (t: Date) => Math.floor((t.getTime() - 7 * 3_600_000) / 86_400_000);

/** Records one finished game. A game already recorded stays as it was. */
export async function recordGameStat(tx: Tx, matchId: string, game: { gameNo: number; winnerSeat: number | null; reason: string; facts: GameFacts }, now = new Date()) {
  const [m] = await tx.select().from(match).where(eq(match.id, matchId));
  if (!m) return;
  const players = await tx.select({
    seat: matchPlayer.seat, userId: matchPlayer.userId, email: user.email, deckId: matchPlayer.deckId, versionId: matchPlayer.deckVersionId,
    versionNo: deckVersion.versionNo, entries: deckVersion.entries, deckName: deck.name,
  }).from(matchPlayer).leftJoin(user, eq(user.id, matchPlayer.userId)).leftJoin(deck, eq(deck.id, matchPlayer.deckId))
    .leftJoin(deckVersion, eq(deckVersion.id, matchPlayer.deckVersionId)).where(eq(matchPlayer.matchId, matchId));
  // As sendMatch: a seat with no account in these matches is played by the AI
  const ai = (seat: number) => (m.source === "ai" || m.source === "tournament") && players.find((p) => p.seat === seat)?.userId === null;
  const { facts } = game;
  const emblems = facts.emblems ?? null;
  const played = (seat: number): PlayedDeck | null => {
    const p = players.find((x) => x.seat === seat);
    if (!p?.deckId || p.versionId === null || p.versionNo === null) return null;
    // Without the game server's list, the saved version is what was played only before any sideboarding
    const list = facts.decks?.[seat - 1] ?? (game.gameNo === 1 && p.entries ? gameDeck(m.format, p.entries) : null);
    return { deckId: p.deckId, versionId: p.versionId, versionNo: p.versionNo, name: p.deckName ?? "", main: list?.main ?? null, sideboard: list?.sideboard ?? null };
  };
  await tx.insert(gameStat).values({
    matchId, gameNo: game.gameNo, endedAt: now, format: m.format, bestOf: m.bestOf, source: m.source, queue: m.queue, rated: m.rated,
    seat1Ai: ai(1), seat2Ai: ai(2), firstSeat: facts.firstSeat ?? null, winnerSeat: game.winnerSeat, reason: game.reason, emblems,
    seat1Bot: facts.botUsed?.[0] ?? false, seat2Bot: facts.botUsed?.[1] ?? false,
    seat1Deck: played(1), seat2Deck: played(2),
    // Only the site's test accounts. Players without an email and visitors have other .invalid addresses, and count
    excluded: players.some((p) => p.email?.endsWith("@tumbledmtg.invalid")),
  }).onConflictDoNothing();

  // A change to what either emblem does always starts a new rules period
  if (!emblems) return;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('stats_rules_period'))`);
  const [last] = await tx.select().from(statsRulesPeriod).orderBy(desc(statsRulesPeriod.startedAt), desc(statsRulesPeriod.id)).limit(1);
  if (!last) await tx.insert(statsRulesPeriod).values({ startedAt: now, label: "First recorded rules", emblems });
  else if (!last.emblems) await tx.update(statsRulesPeriod).set({ emblems }).where(eq(statsRulesPeriod.id, last.id));
  else if (last.emblems !== emblems) await tx.insert(statsRulesPeriod).values({ startedAt: now, label: `Emblem change ${localTime(now).slice(0, 10)}`, emblems });
}

/** Marks a major rules change the owner has named: games ending from now on are counted under it. */
export async function startRulesPeriod(db: Db, label: string, now = new Date()) {
  const [last] = await db.select().from(statsRulesPeriod).orderBy(desc(statsRulesPeriod.startedAt), desc(statsRulesPeriod.id)).limit(1);
  await db.insert(statsRulesPeriod).values({ startedAt: now, label, emblems: last?.emblems ?? null });
}

/** "2026-12-21 15:00", Vancouver time (UTC-7 all year). */
const localTime = (t: Date) => new Date(t.getTime() - 7 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

const SOURCES = ["Ranked", "League", "Tournament", "Custom / challenge / Play vs TumbleBot"] as const;
const MATCHUPS = ["AI vs AI", "Human vs AI (human went first)", "Human vs AI (AI went first)", "Human vs AI (first player unknown)", "Human vs Human"] as const;
const SIDEBOARD = ["Pre-sideboard", "Post-sideboard"] as const;
const TIMEOUT = ["Did not end in a timeout", "Ended in a timeout"] as const;
const COMPETITIVE = ["Competitive", "Not competitive"] as const;

type Row = typeof gameStat.$inferSelect;

function sourceOf(g: Row): (typeof SOURCES)[number] {
  if (g.source === "league") return "League";
  if (g.source === "tournament") return "Tournament";
  return g.source === "queue" && g.rated ? "Ranked" : "Custom / challenge / Play vs TumbleBot";
}

function matchupOf(g: Row): (typeof MATCHUPS)[number] {
  if (g.seat1Ai && g.seat2Ai) return "AI vs AI";
  if (!g.seat1Ai && !g.seat2Ai) return "Human vs Human";
  if (g.firstSeat === null) return "Human vs AI (first player unknown)";
  return (g.firstSeat === 1 ? g.seat1Ai : g.seat2Ai) ? "Human vs AI (AI went first)" : "Human vs AI (human went first)";
}

interface Fact { period: number; matchup: string; sideboard: string; timeout: string; source: string; competitive: string; winner: "one" | "two" | "draw" | "unknown" }

const COUNTS = ["Games", "Player One wins", "Player Two wins", "Draws", "First player unknown", "Player One win % (of games with a winner)"];

function counts(list: Fact[]): (string | number)[] {
  const n = (w: Fact["winner"]) => list.filter((f) => f.winner === w).length;
  const one = n("one"), two = n("two");
  return [list.length, one, two, n("draw"), n("unknown"), one + two ? `${((100 * one) / (one + two)).toFixed(1)}%` : ""];
}

export interface Tab { name: string; rows: (string | number)[][] }

/** The spreadsheet as it should be now. */
export async function sheetTabs(db: Db, now = new Date()): Promise<Tab[]> {
  const periods = await db.select().from(statsRulesPeriod).orderBy(asc(statsRulesPeriod.startedAt), asc(statsRulesPeriod.id));
  const games = await db.select().from(gameStat).where(eq(gameStat.excluded, false)).orderBy(asc(gameStat.endedAt), asc(gameStat.matchId), asc(gameStat.gameNo));
  // A repeating TumbleBot match run as best-of-three plays many matches in one: only the first game of each is "pre-sideboard"
  const positions = new Map<string, number>();
  for (const id of new Set(games.filter((g) => isBotLoop(g.matchId) && g.bestOf > 1).map((g) => g.matchId))) {
    const mine = games.filter((g) => g.matchId === id);
    seriesOf(mine.map((g) => g.winnerSeat), mine[0]!.bestOf).position.forEach((p, i) => positions.set(`${id}#${mine[i]!.gameNo}`, p));
  }
  const gameInMatch = (g: Row) => (isBotLoop(g.matchId) ? (g.bestOf > 1 ? positions.get(`${g.matchId}#${g.gameNo}`) ?? g.gameNo : 1) : g.gameNo);
  const periodOf = (g: Row) => Math.max(0, periods.findLastIndex((p) => p.startedAt <= g.endedAt));
  const periodName = (i: number) => periods[i]?.label ?? "First recorded rules";
  const facts: Fact[] = games.map((g) => {
    const source = sourceOf(g);
    return {
      period: periodOf(g), matchup: matchupOf(g), source,
      sideboard: SIDEBOARD[gameInMatch(g) > 1 ? 1 : 0], timeout: TIMEOUT[g.reason === "timeout" ? 1 : 0],
      competitive: COMPETITIVE[source === "Custom / challenge / Play vs TumbleBot" ? 1 : 0],
      winner: g.winnerSeat === null ? "draw" : g.firstSeat === null ? "unknown" : g.winnerSeat === g.firstSeat ? "one" : "two",
    };
  });

  // Two halves, never mixed: games between people first, then games with TumbleBot (an AI player)
  const summary: Tab["rows"] = [[`Updated ${localTime(now)} (Vancouver time)`]];
  const dimensions = [
    ["Players", "matchup", MATCHUPS], ["Sideboarding", "sideboard", SIDEBOARD], ["Timeout", "timeout", TIMEOUT],
    ["Kind of game", "source", SOURCES], ["Competitive", "competitive", COMPETITIVE],
  ] as const;
  const indexes = [...new Set(facts.map((f) => f.period))].sort((a, b) => b - a); // newest first
  if (!indexes.length) indexes.push(0);
  for (const withAi of [false, true]) {
    const inHalf = (matchup: string) => (matchup !== "Human vs Human") === withAi;
    summary.push([], [withAi ? "GAMES WITH TUMBLEBOT" : "GAMES WITHOUT TUMBLEBOT"], ["Rules period", "Broken down by", "Which games", ...COUNTS]);
    for (const i of indexes) {
      const inPeriod = facts.filter((f) => f.period === i && inHalf(f.matchup));
      summary.push([periodName(i), "Everything", "All games", ...counts(inPeriod)]);
      for (const [title, key, values] of dimensions) {
        for (const v of values) {
          if (key === "matchup" && !inHalf(v)) continue;
          const list = inPeriod.filter((f) => f[key] === v);
          // Every row is shown, with zeros, except the one for a fault in the record
          if (list.length || v !== "Human vs AI (first player unknown)") summary.push([periodName(i), title, v, ...counts(list)]);
        }
      }
      summary.push([]);
    }
  }

  const combos = new Map<string, Fact[]>();
  for (const f of facts) {
    const k = JSON.stringify([f.period, f.matchup, f.sideboard, f.timeout, f.source, f.competitive]);
    combos.set(k, [...(combos.get(k) ?? []), f]);
  }
  const breakdown: Tab["rows"] = [["Rules period", "Players", "Sideboarding", "Timeout", "Kind of game", "Competitive", ...COUNTS]];
  for (const [k, list] of [...combos].sort(([a], [b]) => a.localeCompare(b))) {
    const [period, ...rest] = JSON.parse(k) as [number, ...string[]];
    breakdown.push([periodName(period), ...rest, ...counts(list)]);
  }

  const WINNER = { one: "Player One", two: "Player Two", draw: "Draw", unknown: "Unknown" };
  const all: Tab["rows"] = [["Ended (Vancouver time)", "Rules period", "Players", "Sideboarding", "Kind of game", "Competitive", "How it ended", "Winner", "TumbleBot button used by", "Match", "Game", "Player One deck", "Player Two deck"]];
  const link = (d: PlayedDeck | null) => (d ? `${siteUrl()}/decks/${d.deckId}?v=${d.versionNo}` : "");
  games.forEach((g, i) => {
    const f = facts[i]!;
    const bot = [g.seat1Bot, g.seat2Bot].map((used, s) => (used ? (g.firstSeat === null ? "A player" : g.firstSeat === s + 1 ? "Player One" : "Player Two") : null)).filter(Boolean);
    const how = { game_loss: "Game loss", concede: "Concession", timeout: "Timeout", disconnect: "Disconnect", draw: "Draw" }[g.reason] ?? g.reason;
    all.push([localTime(g.endedAt), periodName(f.period), f.matchup, f.sideboard, f.source, f.competitive, how, WINNER[f.winner], bot.join(" and "), g.matchId, g.gameNo,
      g.firstSeat === null ? "" : link(g.firstSeat === 1 ? g.seat1Deck : g.seat2Deck),
      g.firstSeat === null ? "" : link(g.firstSeat === 1 ? g.seat2Deck : g.seat1Deck)]);
  });
  return [{ name: "Summary", rows: summary }, { name: "Breakdown", rows: breakdown }, { name: "Games", rows: all }];
}

/** Sends the spreadsheet's content to the Apps Script web app. Throws if it wasn't written. */
async function sendToSheet(tabs: Tab[]): Promise<void> {
  const res = await fetch(process.env.STATS_SHEET_URL!, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret: process.env.STATS_SHEET_SECRET, tabs }),
    signal: AbortSignal.timeout(60_000),
  });
  const reply = await res.text();
  if (!res.ok || !reply.includes('"ok":true')) throw new Error(`the spreadsheet refused: ${res.status} ${reply.slice(0, 200)}`);
}

const state = globalThis as unknown as { statsSending?: boolean; statsFailedAt?: number };

/**
 * Sends the statistics when they are due: the first time at once; for SEND_EACH_GAME_MS after that whenever there is a
 * new game or rules period; then once a day, when the Deck of the Day changes. Returns whether it sent.
 */
export async function statsTick(db: Db, now = new Date(), send = process.env.STATS_SHEET_URL ? sendToSheet : null, eachGameFor = SEND_EACH_GAME_MS): Promise<boolean> {
  // After a failure, wait five minutes before trying again
  if (!send || state.statsSending || (state.statsFailedAt && now.getTime() - state.statsFailedAt < 300_000)) return false;
  const [s] = await db.select().from(statsSheet).where(eq(statsSheet.id, 1));
  const [g] = await db.select({ n: sql<number>`count(*)::int` }).from(gameStat).where(and(eq(gameStat.excluded, false)));
  const periods = await db.select().from(statsRulesPeriod).orderBy(asc(statsRulesPeriod.id));
  const signature = JSON.stringify([g!.n, periods.map((p) => [p.label, p.startedAt.getTime()])]);
  const eachGame = s && now.getTime() - s.firstSentAt.getTime() < eachGameFor;
  if (s && (eachGame ? signature === s.signature : siteDay(now) <= siteDay(s.lastSentAt))) return false;
  state.statsSending = true;
  try {
    await send(await sheetTabs(db, now));
    await db.insert(statsSheet).values({ id: 1, firstSentAt: now, lastSentAt: now, signature })
      .onConflictDoUpdate({ target: statsSheet.id, set: { lastSentAt: now, signature } });
    state.statsFailedAt = undefined;
    return true;
  } catch (e) {
    state.statsFailedAt = now.getTime();
    throw e;
  } finally {
    state.statsSending = false;
  }
}
