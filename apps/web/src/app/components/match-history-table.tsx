import Link from "next/link";
import { getFormat } from "@tbld/rules";
import type { matchHistory } from "@/lib/play";

export type HistoryRow = Awaited<ReturnType<typeof matchHistory>>[number];

export function MatchHistoryTable({ history }: { history: HistoryRow[] }) {
  return (
  <table className="deck-table">
    <tbody>
      {history.map((h) => (
        <tr key={h.id}>
          <td className="muted">{h.createdAt.toLocaleDateString("en-US", { dateStyle: "medium" })}</td>
          <td>vs {h.opponentUsername ? <Link href={`/players/${h.opponentUsername}`}>{h.opponent}</Link> : h.opponent}</td>
          <td>
            {getFormat(h.format).name} · Bo{h.bestOf}
            {h.tournamentName ? <> · <Link href={`/tournaments/${h.tournamentId}`}>{h.tournamentName}</Link>{h.challongeUrl && <> (<a href={h.challongeUrl} rel="noopener">Challonge</a>)</>}</> : h.source === "league" ? " · League" : h.source === "queue" ? " · Ranked" : ""}
          </td>
          <td>
            <Link href={`/matches/${h.id}`}>
              {h.status === "finished" ? `${h.result === "win" ? "Won" : h.result === "loss" ? "Lost" : "Draw"} ${h.gamesWon}–${h.opponentGames}`
                : h.status === "aborted" ? "No result" : "In progress"}
            </Link>
            {h.shownAfter !== null && h.shownBefore !== null && <span className="muted"> · {h.shownBefore} → {h.shownAfter} ({h.shownAfter - h.shownBefore >= 0 ? "+" : ""}{h.shownAfter - h.shownBefore})</span>}
          </td>
        </tr>
      ))}
    </tbody>
  </table>
  );
}
