import { PlayerLink } from "./components/avatar";
import Link from "next/link";
import { DeckStacks, realBack, sectionGroups } from "./components/decks/stacks";
import { SearchBar } from "./components/search-bar";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import { tournament, tournamentPlayer } from "@/db/schema";
import { placeLabel } from "@/lib/tournament-config";
import { fromList, getFormat, validate } from "@tbld/rules";
import { cardPictureUrl, findCard } from "@/lib/cards";
import { getDeck, listPublicDecks, versionInfo, type VersionInfo } from "@/lib/decks";

export const dynamic = "force-dynamic";

const month = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

const DISCORD_URL = "https://discord.gg/2G4n5bgPgY";

/** Where a deck's stars came from, e.g. "2nd place in Weekly Swiss"; the best finished tournament result. */
async function starSource(db: Db, deckId: string): Promise<string> {
  const [r] = await db
    .select({ name: tournament.name, lo: tournamentPlayer.placeLow, hi: tournamentPlayer.placeHigh })
    .from(tournamentPlayer)
    .innerJoin(tournament, eq(tournament.id, tournamentPlayer.tournamentId))
    .where(and(eq(tournamentPlayer.deckId, deckId), eq(tournament.status, "finished"), ne(tournament.kind, "legacy")))
    .orderBy(desc(sql`coalesce(${tournamentPlayer.starsOverride}, ${tournamentPlayer.stars})`), tournamentPlayer.placeLow)
    .limit(1)
    .catch(() => []);
  if (!r) return "Starred on the old site";
  const place = placeLabel(r.lo, r.hi);
  return place ? `${place} place in ${r.name}` : `Played in ${r.name}`;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * Index of the day's deck. Steps through the list by a fixed stride that shares no factor with its length,
 * so every deck comes up once per cycle and none repeats within four days (as long as there are 5+ decks).
 */
function dailyIndex(day: number, n: number): number {
  if (n < 2) return 0;
  let step = 2654435761 % n || 1;
  while (gcd(step, n) !== 1) step = (step % (n - 1)) + 1;
  return (day * step) % n;
}

type Pickable = { id: string };

/** The deck for a day: about one day in four draws from the fallback pool, the rest from the main pool; a deck shown in the last four days is skipped. */
function dailyPick<T extends Pickable>(day: number, main: T[], extra: T[]): T {
  const poolFor = (d: number) => {
    const h = Math.imul(d ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
    const fallbackDay = (h >>> 13) % 4 === 0;
    return (fallbackDay && extra.length) || !main.length ? extra : main;
  };
  const naive = (d: number) => { const p = poolFor(d); return p[dailyIndex(d, p.length)]!; };
  const recent = new Set([1, 2, 3, 4].map((k) => naive(day - k).id));
  const first = naive(day);
  if (!recent.has(first.id)) return first;
  // Rolled a recent deck: take the next unused one in the same pool, then in the other pool; fallback pool only as a last resort.
  const p = poolFor(day);
  const order = [...p, ...(p === main ? extra : main)];
  const start = Math.max(0, p.indexOf(first));
  for (let i = 1; i < order.length; i++) {
    const c = order[(start + i) % order.length]!;
    if (!recent.has(c.id)) return c;
  }
  return first;
}

/** One public deck per Vancouver day (3+ stars; or 1-2 stars and legal with current card versions; about one day in four any 2-star deck instead), the same for every visitor. */
async function FeaturedDeck({ another }: { another?: string }) {
  const db = getDb();
  // Legality is checked now, not from the stored flag, so a deck with a card that has left the pool never counts.
  // A deck with only 1-2 stars must also have no old version of a card.
  const all = await listPublicDecks(db).catch(() => []);
  const strong = all.filter((d) => d.stars >= 3);
  const weak = all.filter((d) => d.stars >= 1 && d.stars < 3 && validate(getFormat(d.format), d.entries, findCard).legal);
  const info = await versionInfo(db, weak.flatMap((d) => d.entries)).catch(() => null);
  const base = [...strong, ...(info ? weak.filter((d) => d.entries.every((e) => typeof e.cardVersionId !== "number" || info.get(e.cardVersionId)?.current !== false)) : [])];
  // The fallback pool: any other 2-star deck, legal or not.
  const extra = all.filter((d) => d.stars === 2 && !base.includes(d)).sort((a, b) => a.id.localeCompare(b.id));
  const main = base.sort((a, b) => a.id.localeCompare(b.id));
  const decks = [...main, ...extra];
  if (!decks.length) return null;
  // The day changes at midnight in Vancouver, which no longer uses daylight saving (UTC-7 all year).
  const day = Math.floor((Date.now() - 7 * 3_600_000) / 86_400_000);
  // "Show me another" picks a random eligible deck other than the one on screen
  const others = another ? decks.filter((x) => x.id !== another) : decks;
  const pick = another
    ? (others.length ? others : decks)[Math.floor(Math.random() * (others.length || decks.length))]!
    : dailyPick(day, main, extra);
  const d = await getDeck(db, pick.id, null).catch(() => null);
  if (!d) return null;
  const source = await starSource(db, d.id);
  const format = getFormat(d.format);
  const state = fromList(d.list, d.format);
  const versions = await versionInfo(db, d.list.entries).catch(() => new Map<number, VersionInfo>());
  const versionOf = new Map(d.list.entries.map((e) => [`${e.section}:${e.name}`, e.cardVersionId]));
  const sections = format.sections.filter((s) => !s.outside && state.sections[s.id]);
  return (
    <section className="panel featured">
      {!another && <h2>Deck of the Day</h2>}
      <p>
        <span className="featured-stars" title={`${pick.stars} ${pick.stars === 1 ? "star" : "stars"}`}>{"★".repeat(Math.min(pick.stars, 5))}</span>{" "}
        <Link href={`/decks/${d.id}`}>{d.name}</Link> <span className="muted">by <PlayerLink username={d.ownerUsername} name={d.owner} /></span>{" "}
        <Link href={`/?another=${d.id}`} className="button small featured-another" scroll={false}>Show me another</Link>
      </p>
      <p className="muted featured-source">{source}</p>
      {sections.map((s, i) => {
        const groups = sectionGroups(state.sections[s.id]!, s.label, (row, art) => {
          const vid = versionOf.get(`${s.id}:${row.name}`);
          const old = typeof vid === "number" ? versions.get(vid) : undefined;
          const c = findCard(row.name);
          // A card that has left the pool, or an older version of one, shows the picture it had, with a watermark
          const gone = !c && old;
          const stale = old && !old.current;
          const pic = row.arts ? art : gone || stale ? old.picture : c?.picture;
          const note = gone ? `Old card · ${month(old.validFrom)}` : stale ? `Old version · ${month(old.validFrom)}` : undefined;
          const cur = !row.arts && c && !gone && !stale;
          return { pic: cardPictureUrl(pic) ?? null, note, split: cur && c.layout === "split", back: cur ? realBack(c) : null };
        });
        if (!groups.length) return null;
        return (
          <div key={s.id}>
            {i > 0 && <h3 className="stacks-sub">{s.label}</h3>}
            <DeckStacks groups={groups} />
          </div>
        );
      })}
    </section>
  );
}

export default async function Home({ searchParams }: { searchParams: Promise<{ another?: string }> }) {
  const { another } = await searchParams;
  return (
    <>
      <section className="panel hero home-hero">
        <h1>What is TumbledMTG?</h1>
        <p className="home-lead">
          TumbledMTG is a fan-made Magic: The Gathering format. It contains both &lsquo;canon&rsquo; cards and custom cards, all individually selected to form a
          cohesive constructed experience. TBLD is in some ways a reboot of Magic, deconstructing it and rebuilding it with a consistent approach to design and balance.
        </p>
        <p className="home-cta">
          <Link href="/play" className="button big">Play online</Link>
          <a href={DISCORD_URL} className="button big discord-btn">Join our Discord</a>
        </p>
      </section>

      <div className="home-grid">
        <section className="panel">
          <SearchBar />
        </section>

        <section className="panel rules-panel">
          <Link href="/rules/standard" className="big-link">What are the rules?</Link>
        </section>
      </div>
      <hr className="home-divider" />
      <FeaturedDeck another={another} />
    </>
  );
}
