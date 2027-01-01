import { PlayerLink } from "../../components/avatar";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormat } from "@tbld/rules";
import { Bracket, DoubleBracket } from "../../components/tournaments/bracket";
import { AutoRefresh } from "../../components/tournaments/auto-refresh";
import { LocalTime } from "../../components/tournaments/local-time";
import { CancelTournament, RemovePlayer, SetResult, SetStars } from "../../components/tournaments/organiser-tools";
import { EditTournament } from "../../components/tournaments/tournament-forms";
import { TournamentActions } from "../../components/tournaments/tournament-actions";
import { getDb } from "@/db";
import { LOSERS } from "@/lib/pairing";
import { currentUser } from "@/lib/session";
import { placeLabel, STATUS_LABELS, STRUCTURE_LABELS } from "@/lib/tournament-config";
import { tournamentView, type PairingView, type PlayerView, type TournamentView } from "@/lib/tournaments";

export const dynamic = "force-dynamic";
type Params = Promise<{ id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const v = await tournamentView(getDb(), (await params).id, null).catch(() => null);
  return { title: v?.t.name ?? "Tournament not found" };
}

/** "Quarterfinals", "Semifinals", "Final and 3rd place", or "Round n". */
function roundTitle(stage: string, roundNo: number, first: number, total: number): string {
  if (stage === "swiss" || stage === "round_robin") return `Round ${roundNo}`;
  const i = roundNo - first + 1;
  if (stage === "double") return i === total ? "Grand Final" : `Round ${i}`;
  const left = total - i;
  return left === 0 ? "Final and 3rd place" : left === 1 ? "Semifinals" : left === 2 ? "Quarterfinals" : `Round ${i}`;
}

function PlayerName({ p }: { p: { name: string; username: string | null } }) {
  return <PlayerLink username={p.username} name={p.name} />;
}

function Pairing({ v, p, stage, last, latest, viewerId }: { v: TournamentView; p: PairingView; stage: string; last: boolean; latest: boolean; viewerId: string | null }) {
  const by = (id: string | null) => v.players.find((x) => x.userId === id);
  const a = by(p.a)!, b = p.b ? by(p.b) : null;
  const bracketLast = last && stage !== "swiss" && stage !== "round_robin";
  const label = stage === "double" ? (bracketLast ? "Grand Final" : p.table > LOSERS ? `Losers ${p.table - LOSERS}` : `Winners ${p.table}`)
    : bracketLast ? (p.table === 1 ? "Final" : "3rd place") : `Table ${p.table}`;
  const nameCell = (x: PlayerView, id: string) => <span className={p.winner === id ? "winner" : undefined}><PlayerName p={x} /></span>;
  const status = !b ? "Bye"
    : p.status === "finished" ? `${p.gamesA}–${p.gamesB}`
    : p.status === "playing" ? "In progress"
    : p.status === "starting" ? "Waiting for players"
    : p.noResult ? "No result: neither player showed up"
    : p.stuck ? "Couldn't start" : "";
  return (
    <tr>
      <td className="muted">{label}</td>
      <td>{a && nameCell(a, p.a)}</td>
      <td className="muted">vs</td>
      <td>{b ? nameCell(b, p.b!) : <span className="muted">—</span>}</td>
      <td>
        {p.matchId ? <Link href={`/matches/${p.matchId}`}>{status || "Match"}</Link> : status}
        {p.winner && p.status === "finished" && <span className="muted small"> · {by(p.winner)?.name} won</span>}
      </td>
      <td>
        {p.matchId && viewerId && (p.a === viewerId || p.b === viewerId) && (p.status === "starting" || p.status === "playing") && <a className="button" href={`/matches/${p.matchId}/play`}>Go to match</a>}
        {p.matchId && !(viewerId && (p.a === viewerId || p.b === viewerId)) && (p.status === "starting" || p.status === "playing") && <a href={`/matches/${p.matchId}/watch`}>Watch</a>}
        {v.organiser && p.matchId && latest && b && a?.userId && b.userId && <SetResult id={v.t.id} matchId={p.matchId} bestOf={p.bestOf} a={{ userId: a.userId, name: a.name }} b={{ userId: b.userId, name: b.name }} />}
      </td>
    </tr>
  );
}

export default async function TournamentPage({ params }: { params: Params }) {
  const { id } = await params;
  const user = await currentUser();
  const v = await tournamentView(getDb(), id, user?.id ?? null).catch(() => null);
  if (!v) notFound();
  const { t } = v;
  const legacy = t.kind === "legacy";
  const live = ["upcoming", "waiting", "running"].includes(t.status);
  const active = v.players.filter((p) => !p.removed);
  const finished = t.status === "finished";
  const stageFirst = (stage: string) => v.rounds.find((r) => r.stage === stage)?.roundNo ?? 1;
  const bracketTotal = () => v.bracketRounds;
  const isFinalRound = (r: { stage: string; roundNo: number }) => r.roundNo - stageFirst(r.stage) + 1 === bracketTotal();
  return (
    <>
      {live && <AutoRefresh />}
      <p className="small"><Link href="/tournaments">← Tournaments</Link></p>
      <h1>{t.name}</h1>
      <p className="muted">
        {legacy ? `Challonge (${t.legacy?.type ?? "bracket"})` : `${STRUCTURE_LABELS[t.structure] ?? t.structure}${t.structure === "swiss" && t.topCut ? ` with a top ${t.topCut}` : ""} · Best of 3${t.structure === "double_elim" ? " (Grand Final best of 5)" : ""}`} ·{" "}
        <LocalTime iso={t.startsAt.toISOString()} long /> · {STATUS_LABELS[t.status]}
        {t.kind === "weekly" && " · weekly"}
      </p>
      {t.cancelReason && <p className="notice quiet">{t.cancelReason}</p>}
      {t.description && <p className="prose" style={{ whiteSpace: "pre-line" }}>{t.description}</p>}
      {legacy && (
        <p className="notice quiet">
          <span>From the old site. This tournament was played before the new site; the bracket and match results are on <a href={t.legacy?.challongeUrl}>Challonge</a>.</span>
        </p>
      )}
      <TournamentActions
        id={t.id} status={t.status} startsAt={t.startsAt.toISOString()} signedIn={Boolean(user)} discord={Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)}
        me={v.me ? { ...v.me, registered: v.me.registered } : null} legacy={legacy}
        missing={active.filter((p) => !p.checkedIn).length} checked={active.filter((p) => p.checkedIn).length} votes={active.filter((p) => p.voted).length}
      />
      {v.organiser && !legacy && live && (
        <p className="organiser-bar">
          {t.status === "upcoming" && <EditTournament id={t.id} weekly={t.kind === "weekly"} initial={{ name: t.name, description: t.description, structure: t.structure, seeding: t.seeding, topCut: t.topCut, swissRounds: t.swissRounds, startsAt: t.startsAt.toISOString(), botMin: t.botMin, botFill: t.botFill }} />}
          <CancelTournament id={t.id} />
        </p>
      )}

      <h2>Players <span className="muted">{active.length}</span></h2>
      {active.length ? (
        <table className="deck-table tour-list">
          <thead><tr><th>{finished || legacy ? "Place" : ""}</th><th>Player</th><th>Deck</th><th>{finished || legacy ? "Stars" : ""}</th><th /></tr></thead>
          <tbody>
            {active.map((p) => (
              <tr key={p.id}>
                <td>{placeLabel(p.placeLow, p.placeHigh)}</td>
                <td><PlayerName p={p} />{p.dropped && <span className="muted small"> · dropped</span>}</td>
                <td>{p.deck ? <Link href={`/decks/${p.deck.id}?v=${p.deck.versionNo}`}>{p.deck.name}</Link> : <span className="muted small">{legacy ? "" : t.status === "upcoming" || t.status === "waiting" ? "Hidden until the tournament begins" : ""}</span>}</td>
                <td className="stars-cell">
                  {v.organiser && finished && !legacy ? <SetStars id={t.id} playerId={p.id} stars={p.stars} /> : p.stars ? <span title={`${p.stars} stars`}>{"★".repeat(Math.min(p.stars, 5))}</span> : null}
                </td>
                <td>
                  {(t.status === "upcoming" || t.status === "waiting") && !legacy && <span className="muted small">{p.checkedIn ? "Checked in" : "Registered"}</span>}
                  {v.organiser && live && <RemovePlayer id={t.id} playerId={p.id} name={p.name} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="muted">Nobody has registered yet.</p>}

      {v.standings && v.rounds.some((r) => r.stage === "swiss") && (
        <>
          <h2>Standings</h2>
          <table className="deck-table tour-scroll">
            <thead><tr><th>#</th><th>Player</th><th>Points</th><th>Record</th><th title="Opponents' match-win percentage">OMW</th><th title="Game-win percentage">GW</th><th title="Opponents' game-win percentage">OGW</th></tr></thead>
            <tbody>
              {v.standings.map((r, i) => (
                <tr key={r.key} className={r.dropped ? "muted" : undefined}>
                  <td>{i + 1}</td><td>{r.name}</td><td>{r.points}</td><td>{r.wins}–{r.losses}{r.byes ? ` (+${r.byes} bye)` : ""}</td>
                  <td>{Math.round(r.omw * 100)}%</td><td>{Math.round(r.gwp * 100)}%</td><td>{Math.round(r.ogw * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {t.structure === "single_elim" && !legacy && v.rounds.length > 0 && <><h2>Bracket</h2><Bracket v={v} /></>}
      {t.structure === "double_elim" && v.rounds.length > 0 && <DoubleBracket v={v} />}
      {v.rounds.map((r) => (
        <section key={r.roundNo}>
          <h2>{roundTitle(r.stage, r.roundNo, stageFirst(r.stage), bracketTotal())}{r.stage === "cut" && <span className="muted small"> · top cut</span>}</h2>
          <table className="deck-table tour-list">
            <tbody>
              {r.pairings.map((p) => <Pairing key={p.table} v={v} p={p} stage={r.stage} last={isFinalRound(r)} latest={r.roundNo === v.rounds.at(-1)?.roundNo} viewerId={user?.id ?? null} />)}
            </tbody>
          </table>
        </section>
      ))}
      {v.rounds.length > 0 && v.t.status === "running" && <p className="muted small">The next round is paired 2 minutes after the last match of this one ends.</p>}
    </>
  );
}
