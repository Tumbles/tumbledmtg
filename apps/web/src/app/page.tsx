import Link from "next/link";
import { DeckStacks, sectionGroups } from "./components/decks/stacks";
import { SearchBar } from "./components/search-bar";
import { getDb } from "@/db";
import { fromList, getFormat, validate } from "@tbld/rules";
import { cardPictureUrl, findCard } from "@/lib/cards";
import { getDeck, listPublicDecks, versionInfo, type VersionInfo } from "@/lib/decks";

export const dynamic = "force-dynamic";

const DISCORD_URL = "https://discord.gg/2G4n5bgPgY";

/** One public deck per UTC day (3+ stars, or 1+ stars and legal), the same for every visitor. */
async function FeaturedDeck() {
  const db = getDb();
  // Legality is checked now, not from the stored flag, so a deck with a card that has left the pool never counts.
  // A deck with only 1-2 stars must also have no old version of a card.
  const all = await listPublicDecks(db).catch(() => []);
  const strong = all.filter((d) => d.stars >= 3);
  const weak = all.filter((d) => d.stars >= 1 && d.stars < 3 && validate(getFormat(d.format), d.entries, findCard).legal);
  const info = await versionInfo(db, weak.flatMap((d) => d.entries)).catch(() => null);
  const decks = [...strong, ...(info ? weak.filter((d) => d.entries.every((e) => typeof e.cardVersionId !== "number" || info.get(e.cardVersionId)?.current !== false)) : [])]
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!decks.length) return null;
  const day = Math.floor(Date.now() / 86_400_000);
  const pick = decks[(day * 2654435761) % decks.length]!;
  const d = await getDeck(db, pick.id, null).catch(() => null);
  if (!d) return null;
  const format = getFormat(d.format);
  const state = fromList(d.list, d.format);
  const versions = await versionInfo(db, d.list.entries).catch(() => new Map<number, VersionInfo>());
  const versionOf = new Map(d.list.entries.map((e) => [`${e.section}:${e.name}`, e.cardVersionId]));
  const sections = format.sections.filter((s) => !s.outside && state.sections[s.id]);
  return (
    <section className="panel featured">
      <h2>Deck of the Day</h2>
      <p><Link href={`/decks/${d.id}`}>{d.name}</Link> <span className="muted">by {d.owner}</span></p>
      {sections.map((s, i) => {
        const groups = sectionGroups(state.sections[s.id]!, s.label, (row, art) => {
          const vid = versionOf.get(`${s.id}:${row.name}`);
          const old = typeof vid === "number" ? versions.get(vid) : undefined;
          // A card that has left the pool still shows the picture it had
          const pic = row.arts ? art : findCard(row.name)?.picture ?? old?.picture;
          return { pic: cardPictureUrl(pic) ?? null };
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

export default async function Home() {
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
      <FeaturedDeck />
    </>
  );
}
