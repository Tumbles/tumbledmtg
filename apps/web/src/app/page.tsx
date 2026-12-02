import Link from "next/link";
import { LocalTime } from "./components/tournaments/local-time";
import { SearchBar } from "./components/search-bar";
import { getDb } from "@/db";
import { getPool } from "@/lib/cards";
import { STATUS_LABELS, STRUCTURE_LABELS } from "@/lib/tournament-config";
import { schedule, type ScheduleRow } from "@/lib/tournaments";

export const dynamic = "force-dynamic";

const DISCORD_URL = "https://discord.gg/2G4n5bgPgY";

export default async function Home() {
  const total = getPool().cards.length;
  const { live } = await schedule(getDb()).catch(() => ({ live: [] as ScheduleRow[] }));
  const upcoming = live.slice(0, 3);
  return (
    <>
      <section className="panel hero home-hero">
        <h1>What is TumbledMTG?</h1>
        <p className="home-lead">
          TumbledMTG is a fan-made Magic: The Gathering format. It contains both &lsquo;canon&rsquo; cards and custom cards, all individually selected to form a
          cohesive constructed experience. TBLD is in some ways a reboot of Magic, deconstructing it and rebuilding it with a consistent approach to design and balance.
        </p>
        <p className="home-lead">Play online here, build a deck, and join the free-to-enter tournaments. The community lives on Discord.</p>
        <p className="home-cta">
          <Link href="/play" className="button big">Play online</Link>
          <a href={DISCORD_URL} className="button big discord-btn">Join our Discord</a>
        </p>
      </section>

      <div className="home-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>Tournaments</h2>
            <Link href="/tournaments" className="small">All tournaments</Link>
          </div>
          {upcoming.length === 0 ? (
            <p className="muted">Nothing scheduled right now.</p>
          ) : (
            <table className="deck-table">
              <tbody>
                {upcoming.map((r) => (
                  <tr key={r.id}>
                    <td><Link href={`/tournaments/${r.id}`}>{r.name}</Link></td>
                    <td className="muted"><LocalTime iso={r.startsAt.toISOString()} /></td>
                    <td className="muted">{STRUCTURE_LABELS[r.structure] ?? r.structure}</td>
                    <td className="muted">{r.players} {r.players === 1 ? "player" : "players"} · {STATUS_LABELS[r.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="panel">
          <h2>The cards</h2>
          <p className="muted">{total.toLocaleString("en-US")} cards.</p>
          <SearchBar />
          <p className="small"><Link href="/search">Browse all cards</Link> · <Link href="/search/syntax">Search syntax</Link></p>
        </section>

        <section className="panel">
          <h2>Learn the format</h2>
          <p><Link href="/rules/standard">TumbledMTG rules</Link></p>
          <p><Link href="/rules/duplex">Duplex rules</Link></p>
        </section>

        <section className="panel">
          <h2>Decks and rankings</h2>
          <p><Link href="/build">Build a deck</Link></p>
          <p><Link href="/decks">Browse decks</Link></p>
          <p><Link href="/ladder">Ranked ladder</Link> · <Link href="/league">League</Link></p>
        </section>
      </div>
    </>
  );
}
