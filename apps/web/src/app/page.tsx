import Link from "next/link";
import { DeckStacks, sectionGroups } from "./components/decks/stacks";
import { SearchBar } from "./components/search-bar";
import { getDb } from "@/db";
import { getPool } from "@/lib/cards";
import { getFormat, fromList } from "@tbld/rules";
import { cardPictureUrl, findCard } from "@/lib/cards";
import { getDeck, listPublicDecks } from "@/lib/decks";

export const dynamic = "force-dynamic";

const DISCORD_URL = "https://discord.gg/2G4n5bgPgY";

/** One public, legal deck per UTC day, the same for every visitor. */
async function FeaturedDeck() {
  const db = getDb();
  const decks = (await listPublicDecks(db).catch(() => [])).filter((d) => d.legal).sort((a, b) => a.id.localeCompare(b.id));
  if (!decks.length) return null;
  const day = Math.floor(Date.now() / 86_400_000);
  const pick = decks[(day * 2654435761) % decks.length]!;
  const d = await getDeck(db, pick.id, null).catch(() => null);
  if (!d) return null;
  const format = getFormat(d.format);
  const state = fromList(d.list, d.format);
  const main = format.sections[0];
  const sec = main && state.sections[main.id];
  if (!main || !sec) return null;
  const groups = sectionGroups(sec, main.label, (row, art) => ({ pic: cardPictureUrl(row.arts ? art : findCard(row.name)?.picture) ?? null }));
  return (
    <section className="panel featured">
      <div className="panel-head">
        <h2>Featured deck of the day</h2>
        <Link href={`/decks/${d.id}`} className="small">View deck</Link>
      </div>
      <p><Link href={`/decks/${d.id}`}>{d.name}</Link> <span className="muted">by {d.owner}</span></p>
      <DeckStacks groups={groups} />
    </section>
  );
}

export default async function Home() {
  const total = getPool().cards.length;
  return (
    <>
      <section className="panel hero home-hero">
        <h1>What is TumbledMTG?</h1>
        <p className="home-lead">
          TumbledMTG is a fan-made Magic: The Gathering format. It contains both &lsquo;canon&rsquo; cards and custom cards, all individually selected to form a
          cohesive constructed experience. TBLD is in some ways a reboot of Magic, deconstructing it and rebuilding it with a consistent approach to design and balance.
        </p>
        <p className="home-lead">Play online here, build a deck, and join the free-to-enter tournaments.</p>
        <p className="home-cta">
          <Link href="/play" className="button big">Play online</Link>
          <a href={DISCORD_URL} className="button big discord-btn">Join our Discord</a>
        </p>
      </section>

      <div className="home-grid">
        <section className="panel">
          <h2>The cards</h2>
          <p className="muted">{total.toLocaleString("en-US")} cards.</p>
          <SearchBar />
          <p className="small"><Link href="/search">Browse all cards</Link> · <Link href="/search/syntax">Search syntax</Link></p>
        </section>

        <section className="panel rules-panel">
          <Link href="/rules/standard" className="big-link">What are the rules?</Link>
        </section>
      </div>
      <FeaturedDeck />
    </>
  );
}
