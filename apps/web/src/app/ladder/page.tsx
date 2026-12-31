import { PlayerLink } from "../components/avatar";
import type { Metadata } from "next";
import Link from "next/link";
import { getFormat } from "@tbld/rules";
import { getDb } from "@/db";
import { PLAY_FORMATS } from "@/lib/play-config";
import { botDeckLadder } from "@/lib/bot-ratings";
import { ladder, LADDER_DAYS } from "@/lib/ratings";

export const metadata: Metadata = { title: "Ladder" };
export const dynamic = "force-dynamic";

export default async function LadderPage({ searchParams }: { searchParams: Promise<{ format?: string }> }) {
  const { format: f } = await searchParams;
  const format = (PLAY_FORMATS as readonly string[]).includes(f ?? "") ? f! : PLAY_FORMATS[0];
  const rows = await ladder(getDb(), format).catch(() => []);
  const bots = (await botDeckLadder(getDb(), format).catch(() => [])).filter((d) => d.onList);
  return (
    <>
      <div className="play-head">
        <h1>Ladder</h1>
        <span className="spacer" />
        <Link className="small" href="/play">Play</Link>
      </div>
      <p className="muted small">
        Players with a rated match (ranked queue or tournament) in the last {LADDER_DAYS} days. A new player starts at 800, and the rating drops while a player is away.
      </p>
      {rows.length ? (
        <table className="deck-table">
          <thead><tr><th>Place</th><th>Player</th><th>Rating</th><th>Won–lost</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.userId}>
                <td>{r.place}</td>
                <td><PlayerLink username={r.username} name={r.name} /></td>
                <td>{r.rating}</td>
                <td className="muted">{r.wins}–{r.losses}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">Nobody is on the ladder yet.</p>}
      {bots.length > 0 && (
        <>
          <h2>TumbleBot&apos;s decks</h2>
          <p className="muted small">Each deck on TumbleBot&apos;s Choice list is rated as a player of its own, from games between TumbleBots.</p>
          <table className="deck-table">
            <thead><tr><th>Deck</th><th>Rating</th><th>Won–lost</th></tr></thead>
            <tbody>
              {bots.map((d) => (
                <tr key={d.deckId}>
                  <td><Link href={`/decks/${d.deckId}`}>{d.name}</Link></td>
                  <td>{d.rating}</td>
                  <td className="muted">{d.wins}–{d.losses}{d.draws ? `–${d.draws}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
