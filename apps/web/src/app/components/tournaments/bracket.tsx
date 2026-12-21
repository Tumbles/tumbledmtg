import { PlayerLink } from "../avatar";
import Link from "next/link";
import type { PairingView, TournamentView } from "@/lib/tournaments";

type Round = TournamentView["rounds"][number];

const title = (i: number, total: number) => (total - i === 0 ? "Final" : total - i === 1 ? "Semifinals" : total - i === 2 ? "Quarterfinals" : `Round ${i}`);

/** A single-elimination bracket drawn as one column per round, with empty columns for rounds not paired yet. */
export function Bracket({ v }: { v: TournamentView }) {
  const rounds = v.rounds.filter((r) => r.stage === "bracket" || r.stage === "cut");
  const total = v.bracketRounds;
  if (!rounds.length || !total) return null;
  const first = rounds[0]!.roundNo;
  const by = (id: string | null) => v.players.find((x) => x.userId === id);
  const slot = (id: string | null, p: PairingView, games: number) => {
    const x = by(id);
    return (
      <div className={`bracket-slot${p.winner && p.winner === id ? " win" : ""}`}>
        <span>{x ? (<PlayerLink username={x.username} name={x.name} />) : "Bye"}</span>
        {p.status === "finished" && <b>{games}</b>}
      </div>
    );
  };
  const cols = Array.from({ length: total }, (_, k) => {
    const i = k + 1;
    const r: Round | undefined = rounds.find((x) => x.roundNo - first + 1 === i);
    return { i, r };
  });
  const tables0 = Math.max(1, rounds[0]!.pairings.filter((p) => p.table !== 2 || total > 1).length);
  return (
    <div className={`bracket${rounds.some((r) => r.pairings.some((p) => p.table === 2 && p.b)) && total > 1 ? " has-third" : ""}`}>
      {cols.map(({ i, r }) => {
        const pairings = r ? r.pairings.filter((p) => !(i === total && p.table === 2)) : [];
        const third = r && i === total ? r.pairings.find((p) => p.table === 2) : undefined;
        const count = r ? pairings.length : Math.max(1, Math.round(tables0 / 2 ** (i - 1)));
        return (
          <div className={`bracket-col${i < total ? " has-next" : ""}${i > 1 ? " has-prev" : ""}`} key={i}>
            <h3>{title(i, total)}</h3>
            <div className="bracket-matches">
              {Array.from({ length: count }, (_, n) => {
                const p = pairings[n];
                return (
                  <div className={`bracket-cell${n % 2 === 0 ? (n + 1 < count ? " pair-top" : "") : " pair-bottom"}`} key={n}>
                  <div className="bracket-match">
                    {i === total && third && third.b && (
                      <div className="bracket-match third">
                        <div className="muted small">3rd place</div>
                        {slot(third.a, third, third.gamesA)}{slot(third.b, third, third.gamesB)}
                        {third.matchId && <Link className="small" href={`/matches/${third.matchId}`}>{third.status === "finished" ? "Match" : "In progress"}</Link>}
                      </div>
                    )}
                    {p ? (
                      <>
                        {slot(p.a, p, p.gamesA)}
                        {p.b ? slot(p.b, p, p.gamesB) : <div className="bracket-slot muted">Bye</div>}
                        {p.matchId && <Link className="small" href={`/matches/${p.matchId}`}>{p.status === "finished" ? "Match" : p.status === "playing" ? "In progress" : "Waiting"}</Link>}
                      </>
                    ) : (
                      <>{[2 * n + 1, 2 * n + 2].map((t) => {
                        // Not paired yet: show the winner of the match feeding this slot as soon as that match is over
                        const feeder = i > 1 ? cols[i - 2]!.r?.pairings.find((x) => x.table === t) : undefined;
                        const w = feeder?.winner ? by(feeder.winner) : undefined;
                        return w
                          ? <div className="bracket-slot" key={t}><span><PlayerLink username={w.username} name={w.name} /></span></div>
                          : <div className="bracket-slot muted" key={t}>To be decided</div>;
                      })}</>
                    )}
                  </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
