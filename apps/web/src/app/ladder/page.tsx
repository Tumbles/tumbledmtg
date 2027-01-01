import { PlayerLink } from "../components/avatar";
import type { Metadata } from "next";
import Link from "next/link";
import { DeckRow } from "../components/decks/deck-row";
import { loadDeckRowData } from "../components/decks/row-data";
import { getDb } from "@/db";
import { PLAY_FORMATS } from "@/lib/play-config";
import { botDeckLadder } from "@/lib/bot-ratings";
import { ladder } from "@/lib/ratings";

export const metadata: Metadata = { title: "Ranked Ladder" };
export const dynamic = "force-dynamic";

export default async function LadderPage({ searchParams }: { searchParams: Promise<{ format?: string }> }) {
  const { format: f } = await searchParams;
  const format = (PLAY_FORMATS as readonly string[]).includes(f ?? "") ? f! : PLAY_FORMATS[0];
  const rows = await ladder(getDb(), format).catch(() => []);
  const bots = (await botDeckLadder(getDb(), format).catch(() => []));
  const data = await loadDeckRowData(bots.map((d) => d.deckId)).catch(() => new Map());
  return (
    <>
      <div className="play-head">
        <h1>Ranked Ladder</h1>
        <span className="spacer" />
        <Link className="small" href="/play">Play</Link>
      </div>
      <p className="muted small">Ratings come from ranked queue games and tournament games.</p>
      {rows.length ? (
        <table className="deck-table standings">
          <thead><tr><th>Place</th><th>Player</th><th>Rating</th><th>Won–lost</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.userId} className={r.place === 1 ? "first" : undefined}>
                <td>{r.place}</td>
                <td><PlayerLink username={r.username} name={r.name} /></td>
                <td>{r.rating}</td>
                <td className="muted">{r.wins}–{r.losses}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="empty-card">
          <p><b>Nobody is on the ladder yet</b></p>
          <Link className="button" href="/play">Play Ranked Game</Link>
        </div>
      )}
      {bots.length > 0 && (
        <details className="bot-ladder">
          <summary><h2>TumbleBot</h2></summary>
          <div className="deck-rows-list">
            {bots.map((d) => {
              const x = data.get(d.deckId);
              return (
                <DeckRow key={d.deckId} id={d.deckId} name={d.name} owner="TumbleBot" date={x?.date} stars={x?.stars ?? 0} colors={x?.colors ?? []} art={x?.art ?? null}>
                  <span className="run-record">{d.rating}</span>
                </DeckRow>
              );
            })}
          </div>
        </details>
      )}
    </>
  );
}
