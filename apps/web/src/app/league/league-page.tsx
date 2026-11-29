import Link from "next/link";
import { getDb } from "@/db";
import { leagueMonth, leagueMonths, leagueView, monthLabel } from "@/lib/leagues";
import { LEAGUE_RUN_MATCHES } from "@/lib/play-config";

/** The standings of one month's league, and its runs. Decks show once a run has ended. */
export async function LeaguePage({ month }: { month: string }) {
  const db = getDb();
  const [view, months] = await Promise.all([leagueView(db, month), leagueMonths(db)]);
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
        Runs of {LEAGUE_RUN_MATCHES} best-of-3 matches. 1 point per match win, 1 more for a {LEAGUE_RUN_MATCHES}–0 run. Decks are published when a run ends.
        {view.current ? "" : " This league has ended."}
      </p>
      <h2>Standings</h2>
      {view.standings.length ? (
        <table className="deck-table">
          <thead><tr><th>Place</th><th>Player</th><th>Points</th><th>Runs</th><th>Won–lost</th></tr></thead>
          <tbody>
            {view.standings.map((r) => (
              <tr key={r.userId}>
                <td>{r.place}</td>
                <td>{r.username ? <Link href={`/players/${r.username}`}>{r.name}</Link> : r.name}{r.trophies > 0 && <span title={`${r.trophies} × ${LEAGUE_RUN_MATCHES}–0`}> {"🏆".repeat(Math.min(r.trophies, 5))}</span>}</td>
                <td>{r.points}</td>
                <td>{r.runs}</td>
                <td className="muted">{r.wins}–{r.losses}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">No runs yet.</p>}
      {view.runs.length > 0 && (
        <>
          <h2>Runs</h2>
          <table className="deck-table">
            <thead><tr><th>Player</th><th>Record</th><th>Deck</th></tr></thead>
            <tbody>
              {[...view.runs].reverse().map((r) => (
                <tr key={r.id}>
                  <td>{r.username ? <Link href={`/players/${r.username}`}>{r.name}</Link> : r.name}</td>
                  <td>{r.wins}–{r.losses}{r.trophy && " 🏆"}{r.status === "active" && <span className="muted"> · in progress</span>}</td>
                  <td>{r.status === "ended" ? <Link href={`/decks/${r.deckId}?v=${r.versionNo}`}>{r.deckName}</Link> : <span className="muted">Shown when the run ends</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}
