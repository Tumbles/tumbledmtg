import { PlayerLink } from "../../components/avatar";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormat } from "@tbld/rules";
import { MatchActions } from "../../components/play/match-actions";
import { getDb } from "@/db";
import { getMatch, type MatchView } from "@/lib/play";
import { clockById, REASON_LABELS, SOURCE_LABELS } from "@/lib/play-config";
import { currentPlayerId, currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";
type Params = Promise<{ id: string }>;

const title = (m: MatchView) => m.players.map((p) => p.name).join(" vs ");

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const m = await getMatch(getDb(), (await params).id).catch(() => null);
  return { title: m ? title(m) : "Match not found", robots: { index: false } };
}

function outcome(m: MatchView): string {
  const seatName = (seat: number | null) => m.players.find((p) => p.seat === seat)?.name ?? "?";
  const reason = m.endReason && !m.legacy ? REASON_LABELS[m.endReason] ?? m.endReason : "";
  if (m.status === "starting") return "Waiting for both players to connect.";
  if (m.status === "playing") return `In progress · ${m.players.map((p) => p.gamesWon).join("–")}`;
  if (m.status === "aborted") return `No result${reason ? `: ${reason}` : ""}.`;
  const score = m.players.map((p) => p.gamesWon).join("–");
  if (m.winnerSeat === null) return `Draw · ${score}`;
  return `${seatName(m.winnerSeat)} won ${score}${reason ? ` (${reason})` : ""}.`;
}

export default async function MatchPage({ params }: { params: Params }) {
  const { id } = await params;
  const me = await currentUser();
  const m = await getMatch(getDb(), id).catch(() => null);
  if (!m) notFound();
  const seated = await currentPlayerId();
  const player = m.players.some((p) => p.userId && p.userId === seated);
  const name = (seat: number | null) => m.players.find((p) => p.seat === seat)?.name ?? "Draw";
  return (
    <>
      <h1>{title(m)}</h1>
      <p className="muted">
        Best of {m.bestOf} · {clockById(m.clock)?.label ?? m.clock} · {SOURCE_LABELS[m.source] ?? m.source}
        {m.rated && " · rated"} · {m.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
      </p>
      {m.tournamentId && (
        <p className="small">
          <Link href={`/tournaments/${m.tournamentId}`}>{m.tournamentName ?? "Tournament page"}</Link> · round {m.roundNo}
          {m.challongeUrl && <> · <a href={m.challongeUrl} rel="noopener">Challonge</a></>}
        </p>
      )}
      <p className="outcome">{outcome(m)}</p>
      <MatchActions id={m.id} player={player} status={m.status} source={m.source} />
      <table className="deck-table">
        <thead><tr><th>Player</th><th>Deck</th><th>Games</th><th />{m.rated && <th>Rating</th>}</tr></thead>
        <tbody>
          {m.players.map((p) => {
            const live = p.deckVisibility !== "deleted" && p.deckVisibility !== "none";
            const mine = Boolean(me && me.id === p.deckOwnerId && live);
            const showDeck = p.deckId && (mine || (m.source === "tournament" ? p.runEnded && live : p.deckVisibility === "public" || p.deckVisibility === "unlisted" || (m.source === "league" && p.runEnded && live)));
            return (
              <tr key={p.seat}>
                <td><PlayerLink username={p.username} name={p.name} /></td>
                <td>{showDeck ? <Link href={`/decks/${p.deckId}?v=${p.versionNo}`}>{p.deckName}</Link> : p.deckVisibility === "none" ? <span className="muted">No deck record</span> : <span className="muted">{p.deckVisibility === "deleted" ? "Deleted deck" : "Private deck"}</span>}</td>
                <td>{p.gamesWon}</td>
                <td>{p.result === "win" ? "Won" : p.result === "loss" ? "Lost" : p.result === "draw" ? "Draw" : ""}</td>
                {m.rated && <td className="muted">{p.shownBefore !== null && p.shownAfter !== null ? `${p.shownBefore} → ${p.shownAfter} (${p.shownAfter - p.shownBefore >= 0 ? "+" : ""}${p.shownAfter - p.shownBefore})` : ""}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {m.games.length > 0 && <h2>Games</h2>}
      {m.games.map((g) => (
        <details key={g.gameNo} className="game-log">
          <summary>Game {g.gameNo}: {g.winnerSeat === null ? "draw" : `${name(g.winnerSeat)} won`}{REASON_LABELS[g.reason] ? ` (${REASON_LABELS[g.reason]})` : ""} · log</summary>
          <ol>{g.log.map((line, i) => <li key={i}>{line}</li>)}</ol>
        </details>
      ))}
    </>
  );
}
