import { PlayerLink } from "./avatar";
import Link from "next/link";
import { getFormat } from "@tbld/rules";
import type { matchHistory } from "@/lib/play";

export type HistoryRow = Awaited<ReturnType<typeof matchHistory>>[number];

/** The one place that links to a match page: each row's result. */
export function MatchHistoryTable({ history }: { history: HistoryRow[] }) {
  return (
    <div className="mh-list">
      <div className="mh-row mh-head" aria-hidden><span>Date</span><span>Opponent</span><span>Format</span><span>Result</span></div>
      {history.map((h) => {
        const label = h.status === "finished" ? `${h.result === "win" ? "Won" : h.result === "loss" ? "Lost" : "Draw"} ${h.gamesWon}–${h.opponentGames}` : h.status === "aborted" ? "No result" : "In progress";
        const tone = h.status !== "finished" ? "" : h.result === "win" ? " win" : h.result === "loss" ? " loss" : "";
        return (
          <div className="mh-row" key={h.id}>
            <span className="muted mh-date">{h.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}</span>
            <span className="mh-opp"><PlayerLink username={h.opponentUsername} name={h.opponent} /></span>
            <span className="mh-fmt">
              Best of {h.bestOf}
              {h.tournamentName ? <> · <Link href={`/tournaments/${h.tournamentId}`}>{h.tournamentName}</Link>{h.challongeUrl && <> (<a href={h.challongeUrl} rel="noopener">Challonge</a>)</>}</> : h.source === "league" ? " · League" : h.source === "queue" ? " · Ranked" : null}
            </span>
            <span className="mh-res">
              <Link className={`mh-pill${tone}`} href={`/matches/${h.id}`}>{label}</Link>
              {h.shownAfter !== null && h.shownBefore !== null && <span className="muted small"> {h.shownBefore} → {h.shownAfter} ({h.shownAfter - h.shownBefore >= 0 ? "+" : ""}{h.shownAfter - h.shownBefore})</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
