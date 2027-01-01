import { PlayerLink } from "../../components/avatar";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MatchActions } from "../../components/play/match-actions";
import { loadDeckRowData } from "../../components/decks/row-data";
import { getDb } from "@/db";
import { getMatch, type MatchView } from "@/lib/play";
import { REASON_LABELS, SOURCE_LABELS } from "@/lib/play-config";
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
  const winner = m.winnerSeat === null ? null : m.players.find((p) => p.seat === m.winnerSeat) ?? null;
  const shows = m.players.map((p) => {
    const live = p.deckVisibility !== "deleted" && p.deckVisibility !== "none";
    const mine = Boolean(me && me.id === p.deckOwnerId && live);
    return Boolean(p.deckId) && (mine || (m.source === "tournament" ? p.runEnded && live : p.deckVisibility === "public" || p.deckVisibility === "unlisted" || (m.source === "league" && p.runEnded && live)));
  });
  const data = await loadDeckRowData(m.players.filter((_, i) => shows[i]).map((p) => p.deckId!)).catch(() => new Map());
  const score = m.players.map((p) => p.gamesWon).join("–");
  const done = m.status === "finished";
  const minutes = m.finishedAt ? Math.max(1, Math.round((m.finishedAt.getTime() - m.createdAt.getTime()) / 60000)) : null;
  const total = m.players.reduce((n, p) => n + p.gamesWon, 0);
  return (
    <>
      {m.tournamentId && (
        <p className="small"><Link href={`/tournaments/${m.tournamentId}`}>← {m.tournamentName ?? "Tournament page"}</Link>{m.roundNo ? <> · Round {m.roundNo}</> : null}{m.challongeUrl && <> · <a href={m.challongeUrl} rel="noopener">Challonge</a></>}</p>
      )}
      <h1>{title(m)}</h1>
      <div className="mp-chips">
        <span>Best of {m.bestOf}</span>
        {minutes && done && <span>{minutes} {minutes === 1 ? "minute" : "minutes"}</span>}
        <span>{SOURCE_LABELS[m.source] ?? m.source}</span>
        <span>{m.createdAt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</span>
        {m.rated && <span>Rated</span>}
      </div>
      <div className={`mp-banner${done && winner ? " decided" : ""}`}>
        <div><b>{done ? (winner ? `${winner.name} won` : "Draw") : m.status === "aborted" ? "No result" : m.status === "starting" ? "Waiting for both players" : "In progress"}</b>
          <div className="small muted">{done ? `${total} ${total === 1 ? "game" : "games"} played${m.endReason && !m.legacy && REASON_LABELS[m.endReason] ? ` · ${REASON_LABELS[m.endReason]}` : ""}` : m.status === "aborted" && m.endReason && !m.legacy ? REASON_LABELS[m.endReason] ?? m.endReason : ""}</div></div>
        {(done || m.status === "playing") && <span className="mp-score">{score}</span>}
      </div>
      <MatchActions id={m.id} player={player} status={m.status} source={m.source} />
      <div className="mp-players">
        {m.players.map((p, i) => {
          const d = p.deckId ? data.get(p.deckId) : undefined;
          const won = done && m.winnerSeat === p.seat;
          const lost = done && m.winnerSeat !== null && m.winnerSeat !== p.seat;
          return (
            <section key={p.seat} className={`mp-card${won ? " won" : ""}`}>
              <header><PlayerLink username={p.username} name={p.name} />{(won || lost) && <span className={`mp-result ${won ? "win" : "loss"}`}>{won ? "Won" : "Lost"}</span>}</header>
              <div className="mp-deck">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {shows[i] && d?.art && <Link className="mp-deck-art" href={`/decks/${p.deckId}?v=${p.versionNo}`} aria-hidden="true" tabIndex={-1}><img src={d.art} alt="" loading="lazy" decoding="async" /></Link>}
                <div className="mp-deck-text">
                  {shows[i] ? (
                    <><Link href={`/decks/${p.deckId}?v=${p.versionNo}`}>{p.deckName}</Link>{d && d.stars > 0 && <span className="deck-row-stars">&nbsp;{"★".repeat(Math.min(d.stars, 5))}</span>}</>
                  ) : p.deckVisibility === "none" ? <span className="muted">No deck record</span> : <span className="muted">{p.deckVisibility === "deleted" ? "Deck deleted" : "Private deck"}</span>}
                </div>
              </div>
              <footer>
                <span className="muted">Games won <b>{p.gamesWon}</b></span>
                {m.rated && p.shownBefore !== null && p.shownAfter !== null && <span className="muted">Rating <b>{p.shownBefore}</b> → <b>{p.shownAfter}</b> <b className={p.shownAfter - p.shownBefore >= 0 ? "up" : "down"}>{p.shownAfter - p.shownBefore >= 0 ? "+" : "−"}{Math.abs(p.shownAfter - p.shownBefore)}</b></span>}
              </footer>
            </section>
          );
        })}
      </div>
      {m.games.length > 0 && <h2>Games</h2>}
      {m.games.map((g) => (
        <details key={g.gameNo} className="game-log">
          <summary>Game {g.gameNo}: {g.winnerSeat === null ? "draw" : `${name(g.winnerSeat)} won`}{REASON_LABELS[g.reason] ? ` (${REASON_LABELS[g.reason]})` : ""}<span className="muted small"> · log</span></summary>
          <ol>{g.log.map((line, i) => <li key={i}>{line}</li>)}</ol>
        </details>
      ))}
    </>
  );
}
