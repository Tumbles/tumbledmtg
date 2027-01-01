/**
 * Usage: pnpm tournaments:import --dir <live-data/tournaments>
 * Imports the old site's Challonge tournaments (one JSON file each: `tournament`, `participants`, and the
 * `description` list of `{ name, decklist }`) as read-only tournament pages. Run after `legacy:import`; safe to repeat.
 *
 * - A tournament keeps its name, date, Challonge URL and each participant's final rank. Ties share places
 *   (Challonge ranks both losing semifinalists 3rd: they share 3rd to 4th).
 * - A participant is matched to an imported old account by Discord name, else by the name without its `#1234`, else
 *   by the `tournaments[]` of the account's profile (the tournament's Challonge URL and the place). The name goes
 *   first because tied players share a place.
 *   An account that has been claimed gives its new user ID. Unmatched participants keep only their name.
 * - The deck is the one in the tournament's description for that name, else the one the account's profile lists for
 *   that tournament; it must be an imported decklist.
 * - Match results are not in the backup: these tournaments have no brackets and don't count for ratings.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import { getDb } from "../src/db";
import { deck, legacyUser, tournament, tournamentPlayer } from "../src/db/schema";

const { values } = parseArgs({ options: { dir: { type: "string" } } });
if (!values.dir) throw new Error("--dir is required");

interface Participant { participant: { name: string; seed?: number; final_rank: number | null; created_at?: string } }
interface File {
  tournament: { tournament?: Record<string, unknown> } & Record<string, unknown>;
  participants: Participant[];
  description: { name: string; decklist?: string }[] | null;
}
interface OldEntry { url?: string; place?: number; decklistUsed?: string }

const db = getDb();
const users = await db.select().from(legacyUser);
const norm = (s: string) => s.trim().toLowerCase();
const base = (s: string) => norm(s.replace(/#\d+$/, ""));
const deckId = (url?: string) => /decklist=([\w-]+)/.exec(url ?? "")?.[1] ?? null;
const entriesOf = (u: (typeof users)[number]) => ((u.data as { tournaments?: OldEntry[] } | null)?.tournaments ?? []);
const nameOf = (u: (typeof users)[number]) => String((u.data as { discordName?: string } | null)?.discordName ?? "");

let added = 0, players = 0, matched = 0, withDeck = 0;
const unmatched: string[] = [];
for (const file of readdirSync(values.dir).filter((f) => f.endsWith(".json")).sort()) {
  const raw = JSON.parse(readFileSync(join(values.dir, file), "utf8")) as File;
  const t = (raw.tournament.tournament ?? raw.tournament) as Record<string, string | number | null>;
  const id = `challonge-${t.id}`;
  const url = `https://challonge.com/${t.url}`;
  const startsAt = new Date(String(t.start_at ?? t.started_at ?? t.created_at));
  const inserted = await db.insert(tournament).values({
    id, kind: "legacy", name: String(t.name), description: "", format: "standard", structure: "legacy", status: "finished", startsAt,
    startedAt: t.started_at ? new Date(String(t.started_at)) : null, finishedAt: t.completed_at ? new Date(String(t.completed_at)) : null,
    legacy: { challongeId: Number(t.id), challongeUrl: url, type: String(t.tournament_type) },
  }).onConflictDoNothing().returning({ id: tournament.id });
  if (!inserted.length) continue;
  added++;

  const ranks = raw.participants.map((p) => p.participant.final_rank).filter((r): r is number => r !== null);
  for (const { participant: p } of raw.participants) {
    const rank = p.final_rank;
    const tied = rank === null ? 0 : ranks.filter((r) => r === rank).length;
    const byProfile = users.filter((u) => entriesOf(u).some((e) => e.url === url && e.place === rank));
    const owner = users.find((u) => norm(nameOf(u)) === norm(p.name))
      ?? users.find((u) => base(nameOf(u)) === base(p.name) || norm(u.username) === base(p.name))
      ?? (byProfile.length === 1 ? byProfile[0] : null)
      ?? null;
    const entry = owner ? entriesOf(owner).find((e) => e.url === url) : undefined;
    const listed = raw.description?.find((d) => norm(d.name) === norm(p.name));
    const wanted = deckId(listed?.decklist) ?? deckId(entry?.decklistUsed);
    const [d] = wanted ? await db.select({ id: deck.id, version: deck.currentVersionId, stars: deck.stars }).from(deck).where(eq(deck.id, wanted)) : [];
    await db.insert(tournamentPlayer).values({
      tournamentId: id, userId: owner?.claimedBy ?? null, legacyUserId: owner?.id ?? null, name: p.name, deckId: d?.id ?? null, deckVersionId: d?.version ?? null,
      // The stars the old site gave the deck that was played
      stars: d?.stars || null,
      seed: p.seed ?? null, placeLow: rank, placeHigh: rank === null ? null : rank + tied - 1, registeredAt: p.created_at ? new Date(p.created_at) : startsAt,
    });
    players++;
    if (owner) matched++; else unmatched.push(`${p.name} (${t.name})`);
    if (d) withDeck++;
  }
}
console.log(`Imported ${added} tournaments, ${players} participants (${matched} matched to old accounts, ${withDeck} with an imported decklist).`);
if (unmatched.length) console.log(`No old account for: ${[...new Set(unmatched.map((u) => u.replace(/ \(.*/, "")))].join(", ")}`);
process.exit(0);
