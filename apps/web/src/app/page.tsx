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
import { dailyDeckId } from "@/lib/daily-deck";
import { monthLabel } from "@/lib/leagues";
import { deckEventUse, getDeck, listPublicDecks, versionInfo, type VersionInfo } from "@/lib/decks";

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
  if (!r) {
    const use = await deckEventUse(db, deckId).catch(() => null);
    return use?.kind === "league" && use.byEvent ? `From the ${monthLabel(use.month)} league` : "Starred on the old site";
  }
  const place = placeLabel(r.lo, r.hi);
  return place ? `${place} place in ${r.name}` : `Played in ${r.name}`;
}

/** One public deck per Vancouver day (3+ stars, or 1-2 stars and legal with current card versions; about one day in four any 2-star deck instead), the same for every visitor. */
async function FeaturedDeck({ another }: { another?: string }) {
  const db = getDb();
  // Legality is checked now, not from the stored flag, so a deck with a card that has left the pool never counts.
  // A deck with only 1-2 stars must also have no old version of a card.
  const all = await listPublicDecks(db, undefined, 100_000).catch(() => []);
  const strong = all.filter((d) => d.stars >= 3);
  const weak = all.filter((d) => d.stars >= 1 && d.stars < 3 && validate(getFormat(d.format), d.entries, findCard).legal);
  const info = await versionInfo(db, weak.flatMap((d) => d.entries)).catch(() => null);
  const base = [...strong, ...(info ? weak.filter((d) => d.entries.every((e) => typeof e.cardVersionId !== "number" || info.get(e.cardVersionId)?.current !== false)) : [])];
  // The 2-star pool: every 2-star deck, legal or not
  const main = base.map((d) => d.id);
  const twoStar = all.filter((d) => d.stars === 2).map((d) => d.id);
  const ids = [...new Set([...main, ...twoStar])];
  if (!ids.length) return null;
  // The day changes at midnight in Vancouver, which no longer uses daylight saving (UTC-7 all year).
  const day = Math.floor((Date.now() - 7 * 3_600_000) / 86_400_000);
  // "Show me another" picks a random eligible deck other than the one on screen
  const others = another ? ids.filter((x) => x !== another) : ids;
  const pickId = another
    ? (others.length ? others : ids)[Math.floor(Math.random() * (others.length || ids.length))]!
    : await dailyDeckId(db, day, main, twoStar, new Map(all.map((x) => [x.id, x.entries])));
  const pick = all.find((x) => x.id === pickId);
  if (!pick) return null;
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
          <SearchBar full />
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
