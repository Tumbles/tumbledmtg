import { PlayerLink } from "../components/avatar";
import Link from "next/link";
import { DeckRow } from "../components/decks/deck-row";
import { loadDeckRowData } from "../components/decks/row-data";
import { getDb } from "@/db";
import { leagueMonth, leagueMonths, leagueView, monthLabel } from "@/lib/leagues";
import { LEAGUE_RUN_MATCHES } from "@/lib/play-config";

/** The standings of one month's league, and its finished runs. Decks show once a run has ended. `sort` picks the column the standings are ordered by. */
export async function LeaguePage({ month, sort }: { month: string; sort?: string }) {
  const db = getDb();
  const by = sort === "trophies" ? "trophies" : "points";
  const [view, months] = await Promise.all([leagueView(db, month, Date.now(), by), leagueMonths(db)]);
  const base = month === leagueMonth() ? "/league" : `/league/${month}`;
  const finished = [...view.runs].reverse().filter((r) => r.status === "ended");
  const running = view.runs.length - finished.length;
  const data = await loadDeckRowData(finished.map((r) => r.deckId)).catch(() => new Map());
  const head = (key: "trophies" | "points", label: string) => (
    <th aria-sort={by === key ? "descending" : undefined}>
      <Link href={key === "points" ? base : `${base}?sort=${key}`} replace scroll={false} className={`sort-link${by === key ? " on" : ""}`}>{label}{by === key ? " ▾" : ""}</Link>
    </th>
  );
  return (
    <>
      <div className="play-head">
        <h1>League · {monthLabel(month)}</h1>
        <span className="spacer" />
        <Link className="small" href="/play">Play</Link>
      </div>
      <nav className="deck-tabs" aria-label="Month">
        {months.map((m) => <Link key={m} href={m === leagueMonth() ? "/league" : `/league/${m}`} className={m === month ? "on" : ""}>{monthLabel(m)}</Link>)}
      </nav>
      <p className="muted small">
        Runs of {LEAGUE_RUN_MATCHES} best-of-3 matches. A finished run earns points by its wins: 5 wins 5 points, 4 wins 3, 3 wins 2, fewer none. Decks become public decklists when a run ends.
        {view.current ? "" : " This league has ended."}
      </p>
      <h2>Standings</h2>
      {view.standings.length ? (
        <table className="deck-table standings">
          <thead><tr><th>Place</th><th>Player</th>{head("trophies", "Trophies")}{head("points", "Points")}</tr></thead>
          <tbody>
            {view.standings.map((r) => (
              <tr key={r.userId} className={r.place === 1 ? "first" : undefined}>
                <td>{r.place}</td>
                <td><PlayerLink username={r.username} name={r.name} /></td>
                <td>{r.trophies}</td>
                <td>{r.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="empty-card">
          <p><b>No runs yet this month</b></p>
          <Link className="button" href="/play">Play League Game</Link>
        </div>
      )}
      {running > 0 && <p className="muted small">{running} {running === 1 ? "run" : "runs"} in progress; its deck shows when it ends.</p>}
      {finished.length > 0 && (
        <>
          <h2>Finished runs</h2>
          <div className="deck-rows-list">
            {finished.map((r) => {
              const d = data.get(r.deckId);
              return (
                <DeckRow key={r.id} id={r.deckId} name={r.deckName} owner={r.name} date={d?.date} stars={d?.stars ?? 0} colors={d?.colors ?? []} art={d?.art ?? null}>
                  <span className={`run-record${r.trophy ? " trophy" : ""}`}>{r.wins}–{r.losses}</span>
                </DeckRow>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
